pub mod cloud_sync;
pub mod crypto;
pub mod profiles;
pub mod settings;

use std::path::Path;

/// Best-effort owner-only (`0600`) permission tightening on Unix/macOS/iOS for
/// sensitive local files (databases, backups, profile metadata, vault keys).
pub fn restrict_file_permissions(path: &Path) {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        if let Ok(meta) = std::fs::symlink_metadata(path) {
            if meta.file_type().is_file() {
                let _ = std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o600));
            }
        }
    }
    #[cfg(not(unix))]
    {
        let _ = path;
    }
}
