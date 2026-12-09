//! Window size and position, kept in `config.json` (TD-04).

use tauri::{PhysicalPosition, PhysicalSize, Runtime, WebviewWindow};

use crate::config::WindowGeometry;

/// A monitor's area in physical pixels.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Area {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
}

/// `true` if the top part of the window (where the title bar is) lies on one of the
/// monitors, so the user can grab it. A position on an unplugged monitor is dropped.
pub fn position_is_visible(geometry: &WindowGeometry, monitors: &[Area]) -> bool {
    let grab_x = geometry
        .x
        .saturating_add((geometry.width / 2).min(100) as i32);
    let grab_y = geometry.y.saturating_add(16);
    monitors.iter().any(|m| {
        grab_x >= m.x
            && grab_y >= m.y
            && i64::from(grab_x) < i64::from(m.x) + i64::from(m.width)
            && i64::from(grab_y) < i64::from(m.y) + i64::from(m.height)
    })
}

pub fn restore<R: Runtime>(window: &WebviewWindow<R>, geometry: Option<&WindowGeometry>) {
    let Some(g) = geometry else { return };
    let _ = window.set_size(PhysicalSize::new(g.width, g.height));
    let monitors: Vec<Area> = window
        .available_monitors()
        .unwrap_or_default()
        .iter()
        .map(|m| Area {
            x: m.position().x,
            y: m.position().y,
            width: m.size().width,
            height: m.size().height,
        })
        .collect();
    if position_is_visible(g, &monitors) {
        let _ = window.set_position(PhysicalPosition::new(g.x, g.y));
    }
    if g.maximized {
        let _ = window.maximize();
    }
}

pub fn capture<R: Runtime>(window: &WebviewWindow<R>) -> Option<WindowGeometry> {
    let size = window.inner_size().ok()?;
    let position = window.outer_position().ok()?;
    if window.is_minimized().unwrap_or(false) {
        return None;
    }
    Some(WindowGeometry {
        width: size.width,
        height: size.height,
        x: position.x,
        y: position.y,
        maximized: window.is_maximized().unwrap_or(false),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn geo(x: i32, y: i32) -> WindowGeometry {
        WindowGeometry {
            width: 1200,
            height: 760,
            x,
            y,
            maximized: false,
        }
    }

    const PRIMARY: Area = Area {
        x: 0,
        y: 0,
        width: 1920,
        height: 1080,
    };
    const LEFT: Area = Area {
        x: -2560,
        y: 0,
        width: 2560,
        height: 1440,
    };

    #[test]
    fn on_primary_monitor() {
        assert!(position_is_visible(&geo(100, 100), &[PRIMARY]));
        assert!(
            position_is_visible(&geo(-50, 0), &[PRIMARY]),
            "partly off the left edge"
        );
    }

    #[test]
    fn on_a_second_monitor() {
        assert!(position_is_visible(&geo(-2000, 200), &[PRIMARY, LEFT]));
        assert!(
            !position_is_visible(&geo(-2000, 200), &[PRIMARY]),
            "monitor unplugged"
        );
    }

    #[test]
    fn off_screen() {
        assert!(!position_is_visible(&geo(5000, 100), &[PRIMARY]));
        assert!(
            !position_is_visible(&geo(100, 1075), &[PRIMARY]),
            "title bar below the screen"
        );
        assert!(!position_is_visible(&geo(100, 100), &[]));
        assert!(!position_is_visible(&geo(i32::MAX, i32::MAX), &[PRIMARY]));
    }
}
