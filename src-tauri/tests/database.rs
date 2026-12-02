use fde_todo_lib::{
    db::{validate_snapshot, Database},
    model::*,
};

fn task() -> Task {
    Task {
        id: uuid::Uuid::new_v4().to_string(),
        title: "测试任务".into(),
        notes: "中文备注\n第二行".into(),
        list_id: "inbox".into(),
        priority: 2,
        due_date: Some("2026-12-01".into()),
        due_time: Some("15:30".into()),
        start_date: None,
        completed_at: None,
        deleted_at: None,
        created_at: now(),
        updated_at: now(),
        position: 1.,
        tag_ids: vec![],
        checklist: vec![ChecklistItem {
            id: uuid::Uuid::new_v4().to_string(),
            title: "检查项".into(),
            completed: false,
        }],
    }
}
#[test]
fn persistent_relations_survive_reopen() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("数据.sqlite3");
    let mut db = Database::open(&path).unwrap();
    db.save_folder(&Folder {
        id: "work".into(),
        name: "工作".into(),
    })
    .unwrap();
    db.save_list(&TaskList {
        id: "project".into(),
        name: "项目".into(),
        color: "#176957".into(),
        folder_id: Some("work".into()),
    })
    .unwrap();
    db.save_tag(&Tag {
        id: "important".into(),
        name: "重点".into(),
        color: "#bc6659".into(),
    })
    .unwrap();
    let mut t = task();
    t.list_id = "project".into();
    t.tag_ids.push("important".into());
    db.save_task(&t).unwrap();
    drop(db);
    let snapshot = Database::open(&path).unwrap().snapshot().unwrap();
    assert_eq!(snapshot.tasks.len(), 1);
    assert_eq!(snapshot.tasks[0].tag_ids, vec!["important"]);
    assert_eq!(snapshot.tasks[0].checklist, t.checklist);
    assert_eq!(snapshot.tasks[0].notes, t.notes);
    assert_eq!(snapshot.lists.len(), 2);
}
#[test]
fn import_round_trip_conflict_and_rollback() {
    let dir = tempfile::tempdir().unwrap();
    let mut source = Database::open(&dir.path().join("source.sqlite3")).unwrap();
    let t = task();
    source.save_task(&t).unwrap();
    let exported = source.snapshot().unwrap();
    let json = serde_json::to_string(&exported).unwrap();
    let mut data: Snapshot = serde_json::from_str(&json).unwrap();
    let mut db = Database::open(&dir.path().join("target.sqlite3")).unwrap();
    assert_eq!(db.import(&data, false).unwrap(), 1);
    assert_eq!(db.snapshot().unwrap().tasks[0].checklist, t.checklist);
    data.tasks[0].title = "修改后".into();
    assert_eq!(db.import(&data, false).unwrap(), 0);
    assert_eq!(db.snapshot().unwrap().tasks[0].title, t.title);
    assert_eq!(db.import(&data, true).unwrap(), 1);
    assert_eq!(db.snapshot().unwrap().tasks[0].title, "修改后");
    let mut invalid = task();
    invalid.list_id = "missing".into();
    data.tasks.push(invalid);
    assert!(db.import(&data, false).is_err());
    assert_eq!(db.snapshot().unwrap().tasks.len(), 1);
    // A cross-database primary-key conflict happens inside the transaction, after an earlier write.
    let mut conflicting = task();
    conflicting.checklist[0].id = t.checklist[0].id.clone();
    data.tasks.pop();
    data.tasks.push(conflicting);
    data.tags.push(Tag {
        id: "newtag".into(),
        name: "应回滚".into(),
        color: "#176957".into(),
    });
    // Snapshot validation catches internal duplicates; transaction rollback is also exercised on save.
    assert!(db.import(&data, false).is_err());
    assert!(db.snapshot().unwrap().tags.is_empty());
}
#[test]
fn task_write_is_atomic_and_purge_requires_trash() {
    let dir = tempfile::tempdir().unwrap();
    let mut db = Database::open(&dir.path().join("tasks.sqlite3")).unwrap();
    let mut t = task();
    db.save_task(&t).unwrap();
    let original = t.title.clone();
    t.title = "不应保存".into();
    t.tag_ids.push("missing-tag".into());
    assert!(db.save_task(&t).is_err());
    assert_eq!(db.snapshot().unwrap().tasks[0].title, original);
    assert!(db.purge(&t.id).is_err());
    t.tag_ids.clear();
    t.deleted_at = Some(now());
    db.save_task(&t).unwrap();
    assert!(db.snapshot().unwrap().tasks[0].deleted_at.is_some());
    db.purge(&t.id).unwrap();
    assert!(db.snapshot().unwrap().tasks.is_empty());
}
#[test]
fn backup_restore_and_invalid_backup_leave_data_untouched() {
    let dir = tempfile::tempdir().unwrap();
    let mut db = Database::open(&dir.path().join("live.sqlite3")).unwrap();
    let mut t = task();
    db.save_task(&t).unwrap();
    let backup = dir.path().join("backup.sqlite3");
    db.backup(&backup).unwrap();
    assert!(db.backup(&backup).is_err());
    t.title = "后来修改".into();
    db.save_task(&t).unwrap();
    let safety = dir.path().join("safety.sqlite3");
    db.restore(&backup, &safety).unwrap();
    assert_eq!(db.snapshot().unwrap().tasks[0].title, "测试任务");
    assert!(safety.exists());
    let previous = Database::open(&safety).unwrap();
    assert_eq!(previous.snapshot().unwrap().tasks[0].title, "后来修改");
    drop(previous);
    let bad = dir.path().join("bad.sqlite3");
    std::fs::write(&bad, "not a sqlite file").unwrap();
    assert!(db
        .restore(&bad, &dir.path().join("should-not-exist.sqlite3"))
        .is_err());
    assert_eq!(db.snapshot().unwrap().tasks[0].title, "测试任务");
}
#[test]
fn dates_and_untrusted_snapshot_are_validated() {
    let mut t = task();
    t.due_date = Some("2026-02-30".into());
    assert!(fde_todo_lib::db::validate_task(&t).is_err());
    t.due_date = None;
    assert!(fde_todo_lib::db::validate_task(&t).is_err());
    let dir = tempfile::tempdir().unwrap();
    let db = Database::open(&dir.path().join("data.sqlite3")).unwrap();
    let mut data = db.snapshot().unwrap();
    data.schema_version = 99;
    assert!(validate_snapshot(&data).is_err());
    data.schema_version = 1;
    data.lists.clear();
    assert!(validate_snapshot(&data).is_err());
}

#[test]
fn palettes_and_bulk_saves_are_validated_atomically() {
    let dir = tempfile::tempdir().unwrap();
    let mut db = Database::open(&dir.path().join("bulk.sqlite3")).unwrap();
    db.settings(&serde_json::json!({"theme":"dark","theme_style":"ocean","week_start":1}))
        .unwrap();
    assert_eq!(db.snapshot().unwrap().settings["theme_style"], "ocean");
    assert!(db
        .settings(&serde_json::json!({"theme":"dark","theme_style":"unknown","week_start":1}))
        .is_err());
    let first = task();
    let mut invalid = task();
    invalid.list_id = "missing-list".into();
    assert!(db.save_tasks(&[first.clone(), invalid]).is_err());
    assert!(db.snapshot().unwrap().tasks.is_empty());
    let second = task();
    db.save_tasks(&[first, second]).unwrap();
    assert_eq!(db.snapshot().unwrap().tasks.len(), 2);
}

#[test]
fn reading_preferences_remain_backward_compatible() {
    let dir = tempfile::tempdir().unwrap();
    let db = Database::open(&dir.path().join("fonts.sqlite3")).unwrap();
    db.settings(&serde_json::json!({"theme":"light","week_start":1}))
        .unwrap();
    db.settings(
        &serde_json::json!({"theme":"light","week_start":1,"font_family":"wenkai","font_size":17}),
    )
    .unwrap();
    assert_eq!(db.snapshot().unwrap().settings["font_family"], "wenkai");
    assert!(db
        .settings(&serde_json::json!({"theme":"light","week_start":1,"font_family":"untrusted"}))
        .is_err());
    assert!(db
        .settings(&serde_json::json!({"theme":"light","week_start":1,"font_size":100}))
        .is_err());
    assert_eq!(db.snapshot().unwrap().settings["font_size"], 17);
}
