use crate::model::*;
use rusqlite::{params, Connection, OptionalExtension};
use std::{
    collections::HashSet,
    path::{Path, PathBuf},
    time::Duration,
};

pub type Result<T> = std::result::Result<T, String>;
fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}
pub struct Database {
    pub conn: Connection,
    pub path: PathBuf,
}

impl Database {
    pub fn open(path: &Path) -> Result<Self> {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).map_err(err)?;
        }
        let conn = Connection::open(path).map_err(err)?;
        let version: i64 = conn
            .query_row("PRAGMA user_version", [], |r| r.get(0))
            .map_err(err)?;
        if version > 1 {
            return Err("数据库来自较新版本，请升级应用后再打开".into());
        }
        conn.busy_timeout(Duration::from_secs(5)).map_err(err)?;
        conn.execute_batch("PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL;
          CREATE TABLE IF NOT EXISTS schema_migrations(version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL);
          CREATE TABLE IF NOT EXISTS folders(id TEXT PRIMARY KEY,name TEXT NOT NULL);
          CREATE TABLE IF NOT EXISTS lists(id TEXT PRIMARY KEY,name TEXT NOT NULL,color TEXT NOT NULL,folder_id TEXT REFERENCES folders(id));
          CREATE TABLE IF NOT EXISTS tags(id TEXT PRIMARY KEY,name TEXT NOT NULL,color TEXT NOT NULL);
          CREATE TABLE IF NOT EXISTS tasks(id TEXT PRIMARY KEY,title TEXT NOT NULL,notes TEXT NOT NULL,list_id TEXT NOT NULL REFERENCES lists(id),priority INTEGER NOT NULL CHECK(priority BETWEEN 0 AND 3),due_date TEXT,due_time TEXT,start_date TEXT,completed_at TEXT,deleted_at TEXT,created_at TEXT NOT NULL,updated_at TEXT NOT NULL,position REAL NOT NULL);
          CREATE INDEX IF NOT EXISTS tasks_dates ON tasks(deleted_at,completed_at,due_date);
          CREATE TABLE IF NOT EXISTS task_tags(task_id TEXT REFERENCES tasks(id) ON DELETE CASCADE,tag_id TEXT REFERENCES tags(id),PRIMARY KEY(task_id,tag_id));
          CREATE TABLE IF NOT EXISTS checklist_items(id TEXT PRIMARY KEY,task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,title TEXT NOT NULL,completed INTEGER NOT NULL,position INTEGER NOT NULL);
          CREATE TABLE IF NOT EXISTS settings(id INTEGER PRIMARY KEY CHECK(id=1),value TEXT NOT NULL);
          INSERT OR IGNORE INTO settings VALUES(1,'{\"theme\":\"system\",\"week_start\":1}');
          INSERT OR IGNORE INTO lists VALUES('inbox','收集箱','#547a9c',NULL);
          INSERT OR IGNORE INTO schema_migrations VALUES(1,datetime('now')); PRAGMA user_version=1;").map_err(err)?;
        Ok(Self {
            conn,
            path: path.to_path_buf(),
        })
    }
    pub fn snapshot(&self) -> Result<Snapshot> {
        let folders = self
            .conn
            .prepare("SELECT id,name FROM folders ORDER BY rowid")
            .map_err(err)?
            .query_map([], |r| {
                Ok(Folder {
                    id: r.get(0)?,
                    name: r.get(1)?,
                })
            })
            .map_err(err)?
            .collect::<std::result::Result<Vec<_>, _>>()
            .map_err(err)?;
        let lists = self
            .conn
            .prepare("SELECT id,name,color,folder_id FROM lists ORDER BY rowid")
            .map_err(err)?
            .query_map([], |r| {
                Ok(TaskList {
                    id: r.get(0)?,
                    name: r.get(1)?,
                    color: r.get(2)?,
                    folder_id: r.get(3)?,
                })
            })
            .map_err(err)?
            .collect::<std::result::Result<Vec<_>, _>>()
            .map_err(err)?;
        let tags = self
            .conn
            .prepare("SELECT id,name,color FROM tags ORDER BY rowid")
            .map_err(err)?
            .query_map([], |r| {
                Ok(Tag {
                    id: r.get(0)?,
                    name: r.get(1)?,
                    color: r.get(2)?,
                })
            })
            .map_err(err)?
            .collect::<std::result::Result<Vec<_>, _>>()
            .map_err(err)?;
        let mut tasks = self.conn.prepare("SELECT id,title,notes,list_id,priority,due_date,due_time,start_date,completed_at,deleted_at,created_at,updated_at,position FROM tasks ORDER BY position,id").map_err(err)?.query_map([], |r| Ok(Task{id:r.get(0)?,title:r.get(1)?,notes:r.get(2)?,list_id:r.get(3)?,priority:r.get(4)?,due_date:r.get(5)?,due_time:r.get(6)?,start_date:r.get(7)?,completed_at:r.get(8)?,deleted_at:r.get(9)?,created_at:r.get(10)?,updated_at:r.get(11)?,position:r.get(12)?,tag_ids:vec![],checklist:vec![]})).map_err(err)?.collect::<std::result::Result<Vec<_>,_>>().map_err(err)?;
        let mut tag_stmt = self
            .conn
            .prepare("SELECT tag_id FROM task_tags WHERE task_id=?1 ORDER BY tag_id")
            .map_err(err)?;
        let mut checks_stmt = self
            .conn
            .prepare(
                "SELECT id,title,completed FROM checklist_items WHERE task_id=?1 ORDER BY position",
            )
            .map_err(err)?;
        for task in &mut tasks {
            task.tag_ids = tag_stmt
                .query_map([&task.id], |r| r.get(0))
                .map_err(err)?
                .collect::<std::result::Result<Vec<String>, _>>()
                .map_err(err)?;
            task.checklist = checks_stmt
                .query_map([&task.id], |r| {
                    Ok(ChecklistItem {
                        id: r.get(0)?,
                        title: r.get(1)?,
                        completed: r.get(2)?,
                    })
                })
                .map_err(err)?
                .collect::<std::result::Result<Vec<_>, _>>()
                .map_err(err)?;
        }
        let raw: String = self
            .conn
            .query_row("SELECT value FROM settings WHERE id=1", [], |r| r.get(0))
            .map_err(err)?;
        Ok(Snapshot {
            schema_version: 1,
            exported_at: now(),
            folders,
            lists,
            tags,
            tasks,
            settings: serde_json::from_str(&raw).map_err(err)?,
        })
    }
    pub fn save_task(&mut self, task: &Task) -> Result<()> {
        validate_task(task)?;
        let tx = self.conn.transaction().map_err(err)?;
        write_task(&tx, task)?;
        tx.commit().map_err(err)
    }
    pub fn save_tasks(&mut self, tasks: &[Task]) -> Result<()> {
        if tasks.len() > 100 {
            return Err("单次最多保存 100 条任务".into());
        }
        let mut ids = HashSet::new();
        for task in tasks {
            validate_task(task)?;
            if !ids.insert(&task.id) {
                return Err("任务 ID 重复".into());
            }
        }
        let tx = self.conn.transaction().map_err(err)?;
        for task in tasks {
            write_task(&tx, task)?;
        }
        tx.commit().map_err(err)
    }
    pub fn save_list(&self, list: &TaskList) -> Result<()> {
        validate_id(&list.id)?;
        validate_name(&list.name)?;
        validate_color(&list.color)?;
        if list.id == "inbox" && list.folder_id.is_some() {
            return Err("收集箱不能放入文件夹".into());
        }
        self.conn.execute("INSERT INTO lists VALUES(?1,?2,?3,?4) ON CONFLICT(id) DO UPDATE SET name=excluded.name,color=excluded.color,folder_id=excluded.folder_id",params![list.id,list.name.trim(),list.color,list.folder_id]).map_err(err)?;
        Ok(())
    }
    pub fn save_folder(&self, folder: &Folder) -> Result<()> {
        validate_id(&folder.id)?;
        validate_name(&folder.name)?;
        self.conn.execute("INSERT INTO folders VALUES(?1,?2) ON CONFLICT(id) DO UPDATE SET name=excluded.name",params![folder.id,folder.name.trim()]).map_err(err)?;
        Ok(())
    }
    pub fn save_tag(&self, tag: &Tag) -> Result<()> {
        validate_id(&tag.id)?;
        validate_name(&tag.name)?;
        validate_color(&tag.color)?;
        self.conn.execute("INSERT INTO tags VALUES(?1,?2,?3) ON CONFLICT(id) DO UPDATE SET name=excluded.name,color=excluded.color",params![tag.id,tag.name.trim(),tag.color]).map_err(err)?;
        Ok(())
    }
    pub fn settings(&self, value: &serde_json::Value) -> Result<()> {
        validate_settings(value)?;
        self.conn
            .execute(
                "UPDATE settings SET value=?1 WHERE id=1",
                [value.to_string()],
            )
            .map_err(err)?;
        Ok(())
    }
    pub fn purge(&self, id: &str) -> Result<()> {
        let count = self
            .conn
            .execute(
                "DELETE FROM tasks WHERE id=?1 AND deleted_at IS NOT NULL",
                [id],
            )
            .map_err(err)?;
        if count != 1 {
            return Err("只能永久删除回收站中的任务".into());
        }
        Ok(())
    }
    pub fn import(&mut self, data: &Snapshot, overwrite: bool) -> Result<usize> {
        validate_snapshot(data)?;
        let tx = self.conn.transaction().map_err(err)?;
        for f in &data.folders {
            tx.execute(if overwrite { "INSERT INTO folders VALUES(?1,?2) ON CONFLICT(id) DO UPDATE SET name=excluded.name" } else { "INSERT OR IGNORE INTO folders VALUES(?1,?2)" },params![f.id,f.name]).map_err(err)?;
        }
        for l in &data.lists {
            tx.execute(if overwrite { "INSERT INTO lists VALUES(?1,?2,?3,?4) ON CONFLICT(id) DO UPDATE SET name=excluded.name,color=excluded.color,folder_id=excluded.folder_id" } else { "INSERT OR IGNORE INTO lists VALUES(?1,?2,?3,?4)" },params![l.id,l.name,l.color,l.folder_id]).map_err(err)?;
        }
        for t in &data.tags {
            tx.execute(if overwrite { "INSERT INTO tags VALUES(?1,?2,?3) ON CONFLICT(id) DO UPDATE SET name=excluded.name,color=excluded.color" } else { "INSERT OR IGNORE INTO tags VALUES(?1,?2,?3)" },params![t.id,t.name,t.color]).map_err(err)?;
        }
        let mut count = 0;
        for t in &data.tasks {
            let exists: bool = tx
                .query_row(
                    "SELECT EXISTS(SELECT 1 FROM tasks WHERE id=?1)",
                    [&t.id],
                    |r| r.get(0),
                )
                .map_err(err)?;
            if !exists || overwrite {
                write_task(&tx, t)?;
                count += 1;
            }
        }
        // Preferences belong to this installation. A merge never silently replaces them.
        tx.commit().map_err(err)?;
        Ok(count)
    }
    pub fn backup(&self, target: &Path) -> Result<()> {
        if target.exists() {
            return Err("目标文件已存在，请选择新的备份文件名".into());
        }
        let temp = target.with_extension(format!("{}.partial", uuid::Uuid::new_v4()));
        let result = (|| {
            self.conn
                .backup("main", &temp, None::<fn(rusqlite::backup::Progress)>)
                .map_err(err)?;
            let check =
                Connection::open_with_flags(&temp, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY)
                    .map_err(err)?;
            integrity(&check)?;
            drop(check);
            std::fs::rename(&temp, target).map_err(err)
        })();
        if result.is_err() {
            let _ = std::fs::remove_file(&temp);
        }
        result
    }
    pub fn restore(&mut self, source: &Path, safety: &Path) -> Result<()> {
        let check = Connection::open_with_flags(source, rusqlite::OpenFlags::SQLITE_OPEN_READ_ONLY)
            .map_err(err)?;
        integrity(&check)?;
        let version: i64 = check
            .query_row("PRAGMA user_version", [], |r| r.get(0))
            .map_err(err)?;
        if version != 1 {
            return Err("备份版本不受支持".into());
        }
        // A valid SQLite file can still be an unrelated or malformed database.
        let probe = Database {
            conn: check,
            path: source.to_path_buf(),
        };
        validate_snapshot(&probe.snapshot()?)?;
        drop(probe);
        self.backup(safety)?;
        self.conn
            .restore("main", source, None::<fn(rusqlite::backup::Progress)>)
            .map_err(err)?;
        self.conn
            .execute_batch("PRAGMA foreign_keys=ON;")
            .map_err(err)?;
        Ok(())
    }
}
fn write_task(conn: &Connection, t: &Task) -> Result<()> {
    conn.execute("INSERT INTO tasks VALUES(?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13) ON CONFLICT(id) DO UPDATE SET title=excluded.title,notes=excluded.notes,list_id=excluded.list_id,priority=excluded.priority,due_date=excluded.due_date,due_time=excluded.due_time,start_date=excluded.start_date,completed_at=excluded.completed_at,deleted_at=excluded.deleted_at,updated_at=excluded.updated_at,position=excluded.position",params![t.id,t.title.trim(),t.notes,t.list_id,t.priority,t.due_date,t.due_time,t.start_date,t.completed_at,t.deleted_at,t.created_at,now(),t.position]).map_err(err)?;
    conn.execute("DELETE FROM task_tags WHERE task_id=?1", [&t.id])
        .map_err(err)?;
    for id in &t.tag_ids {
        conn.execute("INSERT INTO task_tags VALUES(?1,?2)", params![t.id, id])
            .map_err(err)?;
    }
    conn.execute("DELETE FROM checklist_items WHERE task_id=?1", [&t.id])
        .map_err(err)?;
    for (i, c) in t.checklist.iter().enumerate() {
        conn.execute(
            "INSERT INTO checklist_items VALUES(?1,?2,?3,?4,?5)",
            params![c.id, t.id, c.title, c.completed, i as i64],
        )
        .map_err(err)?;
    }
    Ok(())
}
fn integrity(conn: &Connection) -> Result<()> {
    let value: String = conn
        .query_row("PRAGMA integrity_check", [], |r| r.get(0))
        .map_err(err)?;
    if value != "ok" {
        return Err("备份完整性检查失败".into());
    }
    let foreign: Option<String> = conn
        .query_row("PRAGMA foreign_key_check", [], |r| r.get(0))
        .optional()
        .map_err(err)?;
    if foreign.is_some() {
        return Err("备份关联数据损坏".into());
    }
    Ok(())
}
fn validate_id(id: &str) -> Result<()> {
    if id.is_empty()
        || id.len() > 100
        || !id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    {
        Err("数据 ID 无效".into())
    } else {
        Ok(())
    }
}
fn validate_name(name: &str) -> Result<()> {
    if name.trim().is_empty() || name.chars().count() > 300 {
        Err("名称不能为空且不能超过 300 字".into())
    } else {
        Ok(())
    }
}
fn validate_color(color: &str) -> Result<()> {
    if color.len() == 7
        && color.starts_with('#')
        && color[1..].bytes().all(|b| b.is_ascii_hexdigit())
    {
        Ok(())
    } else {
        Err("颜色格式无效".into())
    }
}
fn validate_settings(value: &serde_json::Value) -> Result<()> {
    if value
        .get("sidebar_collapsed")
        .is_some_and(|v| !v.is_boolean())
    {
        return Err("侧栏折叠设置无效".into());
    }
    if value
        .get("sidebar_width")
        .is_some_and(|v| !v.as_u64().is_some_and(|n| (200..=360).contains(&n)))
    {
        return Err("侧栏宽度应在 200 到 360 像素之间".into());
    }
    if let Some(groups) = value.get("sidebar_closed_groups") {
        let Some(groups) = groups.as_array() else {
            return Err("侧栏分组设置无效".into());
        };
        if groups.len() > 500
            || groups
                .iter()
                .any(|g| !g.as_str().is_some_and(|s| !s.is_empty() && s.len() <= 160))
        {
            return Err("侧栏分组设置超出范围".into());
        }
    }
    if value
        .get("font_family")
        .is_some_and(|v| !matches!(v.as_str(), Some("noto-sans" | "wenkai" | "system")))
    {
        return Err("未知的界面字体".into());
    }
    if value
        .get("font_size")
        .is_some_and(|v| !matches!(v.as_u64(), Some(15 | 16 | 17)))
    {
        return Err("界面字号无效".into());
    }
    if let Some(style) = value.get("theme_style") {
        if !matches!(
            style.as_str(),
            Some("forest" | "ocean" | "sand" | "rose" | "graphite" | "mint")
        ) {
            return Err("未知的主题配色".into());
        }
    }
    if !value.is_object()
        || !matches!(value["theme"].as_str(), Some("light" | "dark" | "system"))
        || !matches!(value["week_start"].as_u64(), Some(0 | 1))
    {
        return Err("设置格式无效".into());
    }
    Ok(())
}
pub fn validate_task(t: &Task) -> Result<()> {
    validate_id(&t.id)?;
    validate_name(&t.title)?;
    validate_id(&t.list_id)?;
    if t.priority > 3
        || t.notes.len() > 1_000_000
        || !t.position.is_finite()
        || t.checklist.len() > 1000
        || t.tag_ids.len() > 1000
    {
        return Err("任务字段超出范围".into());
    }
    for value in [&t.due_date, &t.start_date].into_iter().flatten() {
        if value.len() != 10 || chrono::NaiveDate::parse_from_str(value, "%Y-%m-%d").is_err() {
            return Err("日期无效".into());
        }
    }
    if let Some(time) = &t.due_time {
        if t.due_date.is_none()
            || time.len() != 5
            || chrono::NaiveTime::parse_from_str(time, "%H:%M").is_err()
        {
            return Err("时间无效或缺少日期".into());
        }
    }
    if t.start_date
        .as_ref()
        .zip(t.due_date.as_ref())
        .is_some_and(|(s, d)| s > d)
    {
        return Err("开始日期不能晚于截止日期".into());
    }
    for value in [
        Some(&t.created_at),
        Some(&t.updated_at),
        t.completed_at.as_ref(),
        t.deleted_at.as_ref(),
    ]
    .into_iter()
    .flatten()
    {
        if chrono::DateTime::parse_from_rfc3339(value).is_err() {
            return Err("记录时间无效".into());
        }
    }
    let mut ids = HashSet::new();
    for c in &t.checklist {
        validate_id(&c.id)?;
        validate_name(&c.title)?;
        if !ids.insert(&c.id) {
            return Err("检查项 ID 重复".into());
        }
    }
    let mut ids = HashSet::new();
    for id in &t.tag_ids {
        validate_id(id)?;
        if !ids.insert(id) {
            return Err("标签关联重复".into());
        }
    }
    Ok(())
}
pub fn validate_snapshot(d: &Snapshot) -> Result<()> {
    if d.schema_version != 1 {
        return Err("不支持的数据版本".into());
    }
    if d.tasks.len() > 100_000
        || d.lists.len() > 10_000
        || d.tags.len() > 10_000
        || d.folders.len() > 10_000
    {
        return Err("导入条目过多".into());
    }
    validate_settings(&d.settings)?;
    let mut ids = HashSet::new();
    for f in &d.folders {
        validate_id(&f.id)?;
        validate_name(&f.name)?;
        if !ids.insert(&f.id) {
            return Err("文件夹 ID 重复".into());
        }
    }
    let folder_ids = ids;
    let mut ids = HashSet::new();
    for l in &d.lists {
        validate_id(&l.id)?;
        validate_name(&l.name)?;
        validate_color(&l.color)?;
        if l.folder_id
            .as_ref()
            .is_some_and(|id| !folder_ids.contains(id))
        {
            return Err("清单引用了不存在的文件夹".into());
        }
        if !ids.insert(&l.id) {
            return Err("清单 ID 重复".into());
        }
    }
    if !ids.contains(&"inbox".to_string()) {
        return Err("导入数据缺少收集箱".into());
    }
    let list_ids = ids;
    let mut ids = HashSet::new();
    for t in &d.tags {
        validate_id(&t.id)?;
        validate_name(&t.name)?;
        validate_color(&t.color)?;
        if !ids.insert(&t.id) {
            return Err("标签 ID 重复".into());
        }
    }
    let tag_ids = ids;
    let mut ids = HashSet::new();
    let mut check_ids = HashSet::new();
    for t in &d.tasks {
        validate_task(t)?;
        if !ids.insert(&t.id) {
            return Err("任务 ID 重复".into());
        }
        if !list_ids.contains(&t.list_id) || t.tag_ids.iter().any(|id| !tag_ids.contains(id)) {
            return Err("任务引用了不存在的清单或标签".into());
        }
        for c in &t.checklist {
            if !check_ids.insert(&c.id) {
                return Err("跨任务检查项 ID 重复".into());
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod navigation_settings_tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn sidebar_settings_remain_backward_compatible_and_validate_bounds() {
        assert!(validate_settings(&json!({"theme":"system","week_start":1})).is_ok());
        for width in [200, 240, 360] {
            assert!(validate_settings(&json!({"theme":"dark","week_start":0,"sidebar_width":width,"sidebar_collapsed":true,"sidebar_closed_groups":["lists","folder:123"]})).is_ok());
        }
        for width in [
            json!(199),
            json!(361),
            json!(240.5),
            json!("240"),
            json!(null),
        ] {
            assert!(validate_settings(
                &json!({"theme":"light","week_start":1,"sidebar_width":width})
            )
            .is_err());
        }
        for (key, value) in [
            ("sidebar_collapsed", json!("false")),
            ("sidebar_closed_groups", json!({})),
            ("sidebar_closed_groups", json!([1])),
            ("sidebar_closed_groups", json!([""])),
        ] {
            let mut settings = json!({"theme":"light","week_start":1});
            settings[key] = value;
            assert!(validate_settings(&settings).is_err());
        }
    }
}
