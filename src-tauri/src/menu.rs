//! The menu bar belongs to the application, while commands and their state
//! belong to a single webview. Keep the AppKit objects for the entire run.
use super::{AppHandle, Emitter, Manager, Reply};
use std::{
    collections::HashMap,
    sync::{Arc, Mutex},
};
use tauri::{
    menu::{
        AboutMetadata, IsMenuItem, Menu, MenuEvent, MenuItem, MenuItemKind,
        PredefinedMenuItem as Native, Submenu, HELP_SUBMENU_ID, WINDOW_SUBMENU_ID,
    },
    WebviewWindow, Window, WindowEvent, Wry,
};

type Title = [&'static str; 2];
type Factory = fn(&AppHandle, Option<&str>) -> tauri::Result<Native<Wry>>;
enum Entry {
    Command(&'static str, Title),
    System(Factory, Title),
    CloseWindow,
    Separator,
}
use Entry::*;

const CLOSE: &str = "window.close";
const GROUPS: &[(&str, Title, &[Entry])] = &[
    (
        "app",
        ["DeltaPane", "DeltaPane"],
        &[
            System(about, ["关于 DeltaPane", "About DeltaPane"]),
            Separator,
            Command("editorSettings", ["编辑器设置…", "Editor Settings…"]),
            Separator,
            System(Native::services, ["服务", "Services"]),
            Separator,
            System(Native::hide, ["隐藏 DeltaPane", "Hide DeltaPane"]),
            System(Native::hide_others, ["隐藏其他应用", "Hide Others"]),
            System(Native::show_all, ["全部显示", "Show All"]),
            Separator,
            System(Native::quit, ["退出 DeltaPane", "Quit DeltaPane"]),
        ],
    ),
    (
        "file",
        ["文件", "File"],
        &[
            Command("newTab", ["新建标签", "New Tab"]),
            Command("newWindow", ["新建窗口", "New Window"]),
            Command("open", ["打开…", "Open…"]),
            Command("recent", ["最近与工作区…", "Recent and Workspace…"]),
            Command("reopenTab", ["重新打开关闭的标签", "Reopen Closed Tab"]),
            Separator,
            Command("save", ["保存", "Save"]),
            Command("saveAs", ["另存为…", "Save As…"]),
            Separator,
            Command("closeTab", ["关闭标签", "Close Tab"]),
            CloseWindow,
        ],
    ),
    (
        "edit",
        ["编辑", "Edit"],
        &[
            Command("undo", ["撤销", "Undo"]),
            Command("redo", ["重做", "Redo"]),
            Separator,
            System(Native::cut, ["剪切", "Cut"]),
            System(Native::copy, ["复制", "Copy"]),
            System(Native::paste, ["粘贴", "Paste"]),
            System(Native::select_all, ["全选", "Select All"]),
            Separator,
            Command("find", ["查找…", "Find…"]),
            Command("replace", ["替换…", "Replace…"]),
        ],
    ),
    (
        "compare",
        ["比较", "Compare"],
        &[
            Command("text", ["文本比较", "Text Comparison"]),
            Command("directory", ["目录比较", "Folder Comparison"]),
            Command("json", ["JSON 比较", "JSON Comparison"]),
            Command("three", ["三方合并", "Three-Way Merge"]),
            Command("session", ["大文件 / Hex", "Large Files / Hex"]),
            Command("git", ["Git 历史…", "Git History…"]),
            Command("more", ["更多比较…", "More Comparisons…"]),
            Separator,
            Command("prevDiff", ["上一处差异", "Previous Difference"]),
            Command("nextDiff", ["下一处差异", "Next Difference"]),
            Command("mergeLeft", ["预览合并到左侧…", "Preview Merge to Left…"]),
            Command("mergeRight", ["预览合并到右侧…", "Preview Merge to Right…"]),
            Separator,
            Command(
                "confirmConflict",
                ["确认当前冲突的预览", "Confirm Conflict Preview"],
            ),
            Command("align", ["手动对齐…", "Align Lines…"]),
            Command("selection", ["比较选区…", "Compare Selections…"]),
        ],
    ),
    (
        "view",
        ["视图", "View"],
        &[
            Command("fold", ["折叠或展开相同行", "Toggle Unchanged Lines"]),
            Command("sync", ["切换同步滚动", "Toggle Synchronized Scrolling"]),
            Separator,
            Command("nextRegion", ["下一个工作区域", "Next Region"]),
            Command("prevRegion", ["上一个工作区域", "Previous Region"]),
            Separator,
            Command(
                "theme",
                ["切换浅色或深色外观", "Toggle Light or Dark Theme"],
            ),
            Command("language", ["切换到英文", "Switch to 简体中文"]),
            Separator,
            System(Native::fullscreen, ["进入全屏幕", "Enter Full Screen"]),
        ],
    ),
    (
        WINDOW_SUBMENU_ID,
        ["窗口", "Window"],
        &[
            System(Native::minimize, ["最小化", "Minimize"]),
            System(Native::zoom, ["缩放", "Zoom"]),
            Separator,
            Command("prevTab", ["上一个标签", "Show Previous Tab"]),
            Command("nextTab", ["下一个标签", "Show Next Tab"]),
            Command("moveTabLeft", ["向左移动标签", "Move Tab Left"]),
            Command("moveTabRight", ["向右移动标签", "Move Tab Right"]),
            Command("detach", ["分离标签到新窗口", "Move Tab to New Window"]),
            Separator,
            System(
                Native::bring_all_to_front,
                ["前置全部窗口", "Bring All to Front"],
            ),
        ],
    ),
    (
        HELP_SUBMENU_ID,
        ["帮助", "Help"],
        &[Command("shortcuts", ["键盘快捷键…", "Keyboard Shortcuts…"])],
    ),
];

fn about(app: &AppHandle, title: Option<&str>) -> tauri::Result<Native<Wry>> {
    Native::about(
        app,
        title,
        Some(AboutMetadata {
            name: Some("DeltaPane".into()),
            version: Some(app.package_info().version.to_string()),
            ..Default::default()
        }),
    )
}

#[derive(PartialEq, Eq)]
struct Profile {
    zh: bool,
    shortcuts: HashMap<String, String>,
    enabled: HashMap<String, bool>,
}

impl Default for Profile {
    fn default() -> Self {
        Self {
            zh: true,
            shortcuts: HashMap::new(),
            enabled: HashMap::new(),
        }
    }
}

impl Profile {
    fn permits(&self, id: &str) -> bool {
        self.enabled.get(id) == Some(&true)
    }

    fn title(&self, id: &str, names: Title) -> String {
        let text = names[usize::from(!self.zh)];
        // The webview owns remappable keydowns (including editor, input and
        // modal focus handling). Registering a second key equivalent here
        // would steal shortcuts from the responder or trigger an action twice.
        match self.shortcuts.get(id) {
            Some(keys) if !keys.is_empty() => format!("{text}　　{keys}"),
            _ => text.to_owned(),
        }
    }
}

#[derive(Default)]
struct Profiles {
    windows: HashMap<String, Arc<Profile>>,
    shown: Arc<Profile>,
}

impl Profiles {
    fn update(
        &mut self,
        label: &str,
        profile: Option<Profile>,
        focused: bool,
    ) -> Option<(Arc<Profile>, Arc<Profile>)> {
        if let Some(profile) = profile {
            self.windows.insert(label.into(), Arc::new(profile));
        }
        let next = self.windows.get(label)?;
        if !focused || *next == self.shown {
            return None;
        }
        let old = std::mem::replace(&mut self.shown, next.clone());
        Some((old, next.clone()))
    }
}

#[derive(Default)]
struct Bar {
    fixed: Vec<(Title, MenuItemKind<Wry>)>,
    commands: Vec<(Title, MenuItem<Wry>)>,
    profiles: Mutex<Profiles>,
}

impl Bar {
    fn sync(&self, label: &str, profile: Option<Profile>, focused: bool) -> tauri::Result<()> {
        let change = self
            .profiles
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .update(label, profile, focused);
        let Some((old, next)) = change else {
            return Ok(());
        };
        if next.zh != old.zh {
            for (titles, item) in &self.fixed {
                let text = titles[usize::from(!next.zh)];
                match item {
                    MenuItemKind::Submenu(menu) => menu.set_text(text)?,
                    MenuItemKind::Predefined(native) => native.set_text(text)?,
                    MenuItemKind::MenuItem(close) => close.set_text(text)?,
                    _ => {}
                }
            }
        }
        for (names, item) in &self.commands {
            let id = item.id().as_ref();
            if old.zh != next.zh || old.shortcuts.get(id) != next.shortcuts.get(id) {
                item.set_text(next.title(id, *names))?;
            }
            if old.permits(id) != next.permits(id) {
                item.set_enabled(next.permits(id))?;
            }
        }
        Ok(())
    }
}

pub fn build(app: &AppHandle) -> tauri::Result<Menu<Wry>> {
    let mut bar = Bar::default();
    let menu = Menu::new(app)?;
    for &(id, names, entries) in GROUPS {
        let group = Submenu::with_id(app, id, names[0], true)?;
        for entry in entries {
            match *entry {
                System(make, names) => {
                    let item = make(app, Some(names[0]))?;
                    group.append(&item)?;
                    bar.fixed.push((names, item.kind()));
                }
                Separator => group.append(&Native::separator(app)?)?,
                CloseWindow => {
                    // Predefined Close captures Cmd+W, which closes a tab here.
                    let names = ["关闭窗口", "Close Window"];
                    let item = MenuItem::with_id(app, CLOSE, names[0], true, Some("Cmd+Shift+W"))?;
                    group.append(&item)?;
                    bar.fixed.push((names, item.kind()));
                }
                Command(id, names) => {
                    let item = MenuItem::with_id(app, id, names[0], false, None::<&str>)?;
                    group.append(&item)?;
                    bar.commands.push((names, item));
                }
            }
        }
        menu.append(&group)?;
        bar.fixed.push((names, group.kind()));
    }
    app.manage(bar);
    Ok(menu)
}

#[tauri::command]
pub fn configure_menu(
    window: WebviewWindow,
    zh: bool,
    shortcuts: HashMap<String, String>,
    enabled: HashMap<String, bool>,
) -> Reply<()> {
    let app = window.app_handle().clone();
    let label = window.label().to_owned();
    // Serialize the whole patch with AppKit focus changes. A late IPC message
    // from the background may update its cache, never the current menu bar.
    window
        .run_on_main_thread(move || {
            let Some(win) = app.get_webview_window(&label) else {
                return;
            };
            let profile = Profile {
                zh,
                shortcuts,
                enabled,
            };
            if let Err(err) =
                app.state::<Bar>()
                    .sync(&label, Some(profile), win.is_focused().unwrap_or(false))
            {
                eprintln!("Could not update the menu: {err}");
            }
        })
        .map_err(|e| e.to_string())
}

pub fn window_event(window: &Window, event: &WindowEvent) {
    let bar = window.state::<Bar>();
    match event {
        WindowEvent::Focused(true) => {
            if let Err(err) = bar.sync(window.label(), None, true) {
                eprintln!("Could not activate the menu: {err}");
            }
        }
        WindowEvent::Destroyed => {
            bar.profiles
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .windows
                .remove(window.label());
        }
        _ => {}
    }
}

pub fn dispatch(app: &AppHandle, event: MenuEvent) {
    let Some(window) = app
        .webview_windows()
        .into_values()
        .find(|w| w.is_focused().unwrap_or(false))
    else {
        return;
    };
    let id = event.id().as_ref();
    if id == CLOSE {
        // Request normal closure, preserving the pending-write and draft guards.
        let _ = window.close();
        return;
    }
    let bar = app.state::<Bar>();
    if !bar
        .commands
        .iter()
        .any(|(_, item)| item.id().as_ref() == id)
    {
        return;
    }
    let allowed = bar
        .profiles
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .windows
        .get(window.label())
        .is_some_and(|p| p.permits(id));
    if allowed {
        let _ = app.emit_to(window.label(), "menu-command", id);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn commands_and_groups_are_unique_and_complete() {
        let mut ids = std::collections::HashSet::new();
        let mut groups = std::collections::HashSet::new();
        for (group, names, entries) in GROUPS {
            assert!(groups.insert(group));
            assert!(names.iter().all(|text| !text.is_empty()));
            for entry in *entries {
                if let Command(id, titles) = entry {
                    assert!(ids.insert(id));
                    assert!(titles.iter().all(|text| !text.is_empty()));
                }
            }
        }
        assert_eq!(groups.len(), 7);
        assert_eq!(ids.len(), 39);
        assert!(!ids.contains(&CLOSE));
    }

    #[test]
    fn background_updates_do_not_change_the_front_window() {
        let mut state = Profiles::default();
        let mut english = Profile {
            zh: false,
            ..Profile::default()
        };
        english.enabled.insert("save".into(), true);
        state.update("main", Some(english), true).unwrap();
        assert!(state
            .update("compare-1", Some(Profile::default()), false)
            .is_none());
        assert!(!state.shown.zh && state.shown.permits("save"));
        let (old, current) = state.update("compare-1", None, true).unwrap();
        assert!(old.permits("save") && !current.permits("save") && current.zh);
        assert!(state
            .update("compare-1", Some(Profile::default()), true)
            .is_none());
        assert!(state.update("not-loaded", None, true).is_none());
        assert!(state.update("main", None, true).unwrap().1.permits("save"));
    }

    #[test]
    fn shortcuts_are_localized_display_hints_and_can_be_cleared() {
        let mut prefs = Profile::default();
        let labels = ["保存", "Save"];
        assert_eq!(prefs.title("save", labels), "保存");
        prefs.shortcuts.insert("save".into(), "⌘⇧S".into());
        assert!(prefs.title("save", labels).ends_with("⌘⇧S"));
        prefs.zh = false;
        prefs.shortcuts.insert("save".into(), String::new());
        assert_eq!(prefs.title("save", labels), "Save");
        assert!(!prefs.permits("save"));
    }
}
