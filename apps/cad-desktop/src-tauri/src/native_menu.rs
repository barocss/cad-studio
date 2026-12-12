use serde::Serialize;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem, Submenu};

/// Tauri event emitted when the user triggers a native OS Menu Bar action (`File / Edit / View / Help`).
pub const DESKTOP_MENU_ACTION_EVENT: &str = "cad-desktop-menu-action";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopMenuActionEvent {
    pub action: String,
}

pub fn is_handled_menu_action(id: &str) -> bool {
    matches!(
        id,
        "file.new"
            | "file.open"
            | "file.save"
            | "file.save_as"
            | "file.export_step"
            | "file.export_stl"
            | "edit.undo"
            | "edit.redo"
            | "view.fit"
            | "view.command_palette"
            | "view.toggle_inspector"
            | "view.toggle_chat"
            | "help.plugins"
            | "help.mcp_setup"
    )
}

/// Builds the standard native OS menu bar (`File / Edit / View / Window / Help`).
pub fn build_native_menu<R: tauri::Runtime>(app: &tauri::AppHandle<R>) -> tauri::Result<Menu<R>> {
    let file_new = MenuItem::with_id(app, "file.new", "New Part", true, Some("CmdOrCtrl+N"))?;
    let file_open = MenuItem::with_id(app, "file.open", "Open…", true, Some("CmdOrCtrl+O"))?;
    let file_save = MenuItem::with_id(app, "file.save", "Save", true, Some("CmdOrCtrl+S"))?;
    let file_save_as =
        MenuItem::with_id(app, "file.save_as", "Save As…", true, Some("CmdOrCtrl+Shift+S"))?;
    let file_export_step =
        MenuItem::with_id(app, "file.export_step", "Export STEP…", true, None::<&str>)?;
    let file_export_stl =
        MenuItem::with_id(app, "file.export_stl", "Export STL…", true, None::<&str>)?;
    let file_sep1 = PredefinedMenuItem::separator(app)?;
    let file_sep2 = PredefinedMenuItem::separator(app)?;

    #[cfg(target_os = "macos")]
    let file_menu = Submenu::with_items(
        app,
        "File",
        true,
        &[
            &file_new,
            &file_open,
            &file_sep1,
            &file_save,
            &file_save_as,
            &file_sep2,
            &file_export_step,
            &file_export_stl,
        ],
    )?;

    #[cfg(not(target_os = "macos"))]
    let file_menu = {
        let file_sep3 = PredefinedMenuItem::separator(app)?;
        let file_quit = PredefinedMenuItem::quit(app, Some("Quit"))?;
        Submenu::with_items(
            app,
            "File",
            true,
            &[
                &file_new,
                &file_open,
                &file_sep1,
                &file_save,
                &file_save_as,
                &file_sep2,
                &file_export_step,
                &file_export_stl,
                &file_sep3,
                &file_quit,
            ],
        )?
    };

    let edit_undo = MenuItem::with_id(app, "edit.undo", "Undo", true, Some("CmdOrCtrl+Z"))?;
    let edit_redo =
        MenuItem::with_id(app, "edit.redo", "Redo", true, Some("CmdOrCtrl+Shift+Z"))?;
    let edit_sep = PredefinedMenuItem::separator(app)?;
    let edit_cut = PredefinedMenuItem::cut(app, None)?;
    let edit_copy = PredefinedMenuItem::copy(app, None)?;
    let edit_paste = PredefinedMenuItem::paste(app, None)?;
    let edit_select_all = PredefinedMenuItem::select_all(app, None)?;
    let edit_menu = Submenu::with_items(
        app,
        "Edit",
        true,
        &[
            &edit_undo,
            &edit_redo,
            &edit_sep,
            &edit_cut,
            &edit_copy,
            &edit_paste,
            &edit_select_all,
        ],
    )?;

    let view_fit = MenuItem::with_id(app, "view.fit", "Fit to View", true, Some("CmdOrCtrl+0"))?;
    let view_palette = MenuItem::with_id(
        app,
        "view.command_palette",
        "Command Palette…",
        true,
        Some("CmdOrCtrl+K"),
    )?;
    let view_sep1 = PredefinedMenuItem::separator(app)?;
    let view_inspector =
        MenuItem::with_id(app, "view.toggle_inspector", "Toggle Inspector", true, None::<&str>)?;
    let view_chat =
        MenuItem::with_id(app, "view.toggle_chat", "Toggle AI Copilot", true, None::<&str>)?;
    let view_sep2 = PredefinedMenuItem::separator(app)?;
    let view_fullscreen = PredefinedMenuItem::fullscreen(app, None)?;
    let view_menu = Submenu::with_items(
        app,
        "View",
        true,
        &[
            &view_fit,
            &view_palette,
            &view_sep1,
            &view_inspector,
            &view_chat,
            &view_sep2,
            &view_fullscreen,
        ],
    )?;

    let win_min = PredefinedMenuItem::minimize(app, None)?;
    let win_max = PredefinedMenuItem::maximize(app, None)?;
    let win_sep = PredefinedMenuItem::separator(app)?;
    let win_close = PredefinedMenuItem::close_window(app, None)?;
    let window_menu = Submenu::with_items(
        app,
        "Window",
        true,
        &[&win_min, &win_max, &win_sep, &win_close],
    )?;

    let help_plugins =
        MenuItem::with_id(app, "help.plugins", "Plugin Marketplace…", true, None::<&str>)?;
    let help_mcp =
        MenuItem::with_id(app, "help.mcp_setup", "Agent MCP Setup…", true, None::<&str>)?;
    let help_menu = Submenu::with_items(app, "Help", true, &[&help_plugins, &help_mcp])?;

    #[cfg(target_os = "macos")]
    {
        let app_about = PredefinedMenuItem::about(app, Some("About BaroCSS CAD"), None)?;
        let app_sep1 = PredefinedMenuItem::separator(app)?;
        let app_services = PredefinedMenuItem::services(app, None)?;
        let app_sep2 = PredefinedMenuItem::separator(app)?;
        let app_hide = PredefinedMenuItem::hide(app, None)?;
        let app_hide_others = PredefinedMenuItem::hide_others(app, None)?;
        let app_show_all = PredefinedMenuItem::show_all(app, None)?;
        let app_sep3 = PredefinedMenuItem::separator(app)?;
        let app_quit = PredefinedMenuItem::quit(app, None)?;
        let app_menu = Submenu::with_items(
            app,
            "BaroCSS CAD",
            true,
            &[
                &app_about,
                &app_sep1,
                &app_services,
                &app_sep2,
                &app_hide,
                &app_hide_others,
                &app_show_all,
                &app_sep3,
                &app_quit,
            ],
        )?;
        Menu::with_items(
            app,
            &[
                &app_menu,
                &file_menu,
                &edit_menu,
                &view_menu,
                &window_menu,
                &help_menu,
            ],
        )
    }

    #[cfg(not(target_os = "macos"))]
    {
        Menu::with_items(
            app,
            &[
                &file_menu,
                &edit_menu,
                &view_menu,
                &window_menu,
                &help_menu,
            ],
        )
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn handled_menu_actions_cover_standard_os_commands() {
        assert!(is_handled_menu_action("file.new"));
        assert!(is_handled_menu_action("file.open"));
        assert!(is_handled_menu_action("file.save"));
        assert!(is_handled_menu_action("file.save_as"));
        assert!(is_handled_menu_action("edit.undo"));
        assert!(is_handled_menu_action("edit.redo"));
        assert!(is_handled_menu_action("view.fit"));
        assert!(!is_handled_menu_action("unknown.action"));
    }
}
