use fde_todo_lib::ai::*;
use serde_json::json;
use std::{
    io::{Read, Write},
    net::TcpListener,
};
fn input(id: &str, base: &str, kind: &str) -> ProviderInput {
    ProviderInput {
        id: id.into(),
        name: "测试来源".into(),
        kind: kind.into(),
        base_url: base.into(),
        model: "test-model".into(),
        active: false,
        api_key: None,
        clear_key: false,
    }
}
fn server(body: serde_json::Value, status: &str) -> (String, std::thread::JoinHandle<String>) {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let address = format!("http://{}", listener.local_addr().unwrap());
    let status = status.to_string();
    let handle = std::thread::spawn(move || {
        let (mut stream, _) = listener.accept().unwrap();
        stream
            .set_read_timeout(Some(std::time::Duration::from_secs(10)))
            .unwrap();
        let mut data = Vec::new();
        let mut chunk = [0; 4096];
        loop {
            let n = stream.read(&mut chunk).unwrap();
            if n == 0 {
                break;
            }
            data.extend_from_slice(&chunk[..n]);
            if let Some(end) = data.windows(4).position(|v| v == b"\r\n\r\n") {
                let headers = String::from_utf8_lossy(&data[..end]);
                let length = headers
                    .lines()
                    .find_map(|l| {
                        l.to_ascii_lowercase()
                            .strip_prefix("content-length:")
                            .and_then(|s| s.trim().parse::<usize>().ok())
                    })
                    .unwrap_or(0);
                if data.len() >= end + 4 + length {
                    break;
                }
            }
        }
        let body = body.to_string();
        write!(stream,"HTTP/1.1 {status}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",body.len()).unwrap();
        String::from_utf8(data).unwrap()
    });
    (address, handle)
}
#[test]
fn validates_endpoints_and_suggestions() {
    assert_eq!(
        normalize_base("openai", "https://example.com/chat/completions").unwrap(),
        "https://example.com/v1"
    );
    assert_eq!(
        normalize_base("openai", "https://example.com/custom/v1/models").unwrap(),
        "https://example.com/custom/v1"
    );
    assert_eq!(
        normalize_base("ollama", "http://localhost:11434/api/tags").unwrap(),
        "http://localhost:11434"
    );
    for url in [
        "file:///tmp/key",
        "https://user:pass@example.com",
        "https://example.com?key=secret",
        "https://example.com/#key",
    ] {
        assert!(normalize_base("openai", url).is_err());
    }
    assert_eq!(
        parse_suggestion("create", "```json\n{\"tasks\":[{\"title\":\"计划\"}]}\n```")
            .unwrap()
            .tasks
            .len(),
        1
    );
    for text in [
        "{}",
        "{\"tasks\":[{\"title\":\"  \"}]}",
        "{\"notes\":\"wrong action\"}",
        "{\"tasks\":[{\"title\":\"a\",\"priority\":3}]}",
    ] {
        assert!(parse_suggestion("create", text).is_err());
    }
    let many = json!({"checklist":vec!["检查";41]});
    assert!(parse_suggestion("split", &many.to_string()).is_err());
    assert!(parse_suggestion("rewrite", "{\"notes\":\"清晰的备注\"}").is_ok());
}
#[cfg(windows)]
#[test]
fn encrypted_provider_crud_and_default() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("ai.sqlite3");
    let mut db = AiStore::open(&path).unwrap();
    let mut first = input("one", "http://localhost:11434", "ollama");
    first.api_key = Some("fake-secret-for-encryption-test".into());
    db.save(&first).unwrap();
    let list = db.list().unwrap();
    assert!(list[0].active && list[0].has_key);
    assert!(!serde_json::to_string(&list)
        .unwrap()
        .contains("fake-secret"));
    let bytes: Vec<u8> = db
        .conn
        .query_row("SELECT secret FROM providers", [], |r| r.get(0))
        .unwrap();
    assert!(!bytes.windows(11).any(|s| s == b"fake-secret"));
    first.api_key = None;
    db.save(&first).unwrap();
    assert!(db.list().unwrap()[0].has_key);
    first.base_url = "http://localhost:11435".into();
    assert!(db.save(&first).is_err());
    first.clear_key = true;
    db.save(&first).unwrap();
    assert!(!db.list().unwrap()[0].has_key);
    let mut second = input("two", "https://example.com/v1", "openai");
    second.active = true;
    db.save(&second).unwrap();
    assert!(!db.list().unwrap()[0].active);
    db.remove("two").unwrap();
    assert!(db.list().unwrap()[0].active);
    drop(db);
    assert_eq!(AiStore::open(&path).unwrap().list().unwrap().len(), 1);
}
#[tokio::test]
async fn requests_match_both_protocols() {
    for kind in ["openai", "ollama"] {
        let (body, suffix) = if kind == "openai" {
            (
                json!({"data":[{"id":"z"},{"id":"a"},{"id":"a"}]}),
                "/v1/models",
            )
        } else {
            (json!({"models":[{"name":"z"},{"name":"a"}]}), "/api/tags")
        };
        let (base, handle) = server(body, "200 OK");
        let db = AiStore::open(std::path::Path::new(":memory:")).unwrap();
        let mut form = input("test", &base, kind);
        form.api_key = Some("fake-http-test-key".into());
        let cfg = db.config_from_input(&form).unwrap();
        assert_eq!(fetch_models(&cfg).await.unwrap(), vec!["a", "z"]);
        let req = handle.join().unwrap();
        assert!(req.starts_with(&format!("GET {suffix} ")));
        assert!(req
            .to_lowercase()
            .contains("authorization: bearer fake-http-test-key"));
        let content = "{\"checklist\":[\"第一步\",\"第二步\"]}";
        let body = if kind == "openai" {
            json!({"choices":[{"message":{"content":content}}]})
        } else {
            json!({"message":{"content":content}})
        };
        let (base, handle) = server(body, "200 OK");
        let form = input("test", &base, kind);
        let cfg = db.config_from_input(&form).unwrap();
        let result = assist(
            cfg,
            &AssistInput {
                request_id: "req-one".into(),
                provider_id: "test".into(),
                action: "split".into(),
                text: "仅此输入".into(),
            },
        )
        .await
        .unwrap();
        assert_eq!(result.checklist.len(), 2);
        let req = handle.join().unwrap();
        let payload: serde_json::Value =
            serde_json::from_str(req.split_once("\r\n\r\n").unwrap().1).unwrap();
        assert_eq!(payload["model"], "test-model");
        assert_eq!(payload["stream"], false);
        assert_eq!(payload["messages"][1]["content"], "仅此输入");
        assert!(req.starts_with(if kind == "openai" {
            "POST /v1/chat/completions "
        } else {
            "POST /api/chat "
        }));
    }
}
#[tokio::test]
async fn service_errors_are_sanitized() {
    let (base, handle) = server(json!({"error":"secret-server-body"}), "401 Unauthorized");
    let db = AiStore::open(std::path::Path::new(":memory:")).unwrap();
    let cfg = db
        .config_from_input(&input("test", &base, "openai"))
        .unwrap();
    let error = fetch_models(&cfg).await.unwrap_err();
    assert!(error.contains("鉴权"));
    assert!(!error.contains("secret-server-body"));
    handle.join().unwrap();
}

#[tokio::test]
async fn free_question_protocol_is_read_only_and_validated() {
    for kind in ["openai", "ollama"] {
        let content = "{\"notes\":\"建议先明确目标，再分配时间。\"}";
        let body = if kind == "openai" {
            json!({"choices":[{"message":{"content":content}}]})
        } else {
            json!({"message":{"content":content}})
        };
        let (base, handle) = server(body, "200 OK");
        let db = AiStore::open(std::path::Path::new(":memory:")).unwrap();
        let cfg = db.config_from_input(&input("test", &base, kind)).unwrap();
        let result = assist(
            cfg,
            &AssistInput {
                request_id: "question-one".into(),
                provider_id: "test".into(),
                action: "ask".into(),
                text: "如何安排今天？".into(),
            },
        )
        .await
        .unwrap();
        assert!(result.tasks.is_empty());
        assert!(result.notes.unwrap().contains("明确目标"));
        let request = handle.join().unwrap();
        assert!(request.contains("如何安排今天"));
    }
    assert!(parse_suggestion("ask", "{\"tasks\":[{\"title\":\"不应自动生成任务\"}]}").is_err());
}
