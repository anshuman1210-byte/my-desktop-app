use std::fs;
use std::path::Path;

use serde::{Deserialize, Serialize};

use crate::commands::measurements::{decode_base64, encode_base64};
use crate::error::{AppError, AppResult};

fn scrub_bytes(buf: &mut [u8]) {
    for b in buf.iter_mut() {
        *b = 0;
    }
    std::hint::black_box(buf);
}

const K: [u32; 64] = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

pub fn sha256_bytes(data: &[u8]) -> [u8; 32] {
    let mut h: [u32; 8] = [
        0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab,
        0x5be0cd19,
    ];

    let bit_len = (data.len() as u64) * 8;
    let mut padded = data.to_vec();
    padded.push(0x80);
    while (padded.len() % 64) != 56 {
        padded.push(0);
    }
    padded.extend_from_slice(&bit_len.to_be_bytes());

    for chunk in padded.chunks_exact(64) {
        let mut w = [0u32; 64];
        for i in 0..16 {
            w[i] = u32::from_be_bytes([
                chunk[4 * i],
                chunk[4 * i + 1],
                chunk[4 * i + 2],
                chunk[4 * i + 3],
            ]);
        }
        for i in 16..64 {
            let s0 = w[i - 15].rotate_right(7) ^ w[i - 15].rotate_right(18) ^ (w[i - 15] >> 3);
            let s1 = w[i - 2].rotate_right(17) ^ w[i - 2].rotate_right(19) ^ (w[i - 2] >> 10);
            w[i] = w[i - 16]
                .wrapping_add(s0)
                .wrapping_add(w[i - 7])
                .wrapping_add(s1);
        }

        let [mut a, mut b, mut c, mut d, mut e, mut f, mut g, mut hh] = h;
        for i in 0..64 {
            let s1 = e.rotate_right(6) ^ e.rotate_right(11) ^ e.rotate_right(25);
            let ch = (e & f) ^ ((!e) & g);
            let temp1 = hh
                .wrapping_add(s1)
                .wrapping_add(ch)
                .wrapping_add(K[i])
                .wrapping_add(w[i]);
            let s0 = a.rotate_right(2) ^ a.rotate_right(13) ^ a.rotate_right(22);
            let maj = (a & b) ^ (a & c) ^ (b & c);
            let temp2 = s0.wrapping_add(maj);

            hh = g;
            g = f;
            f = e;
            e = d.wrapping_add(temp1);
            d = c;
            c = b;
            b = a;
            a = temp1.wrapping_add(temp2);
        }

        h[0] = h[0].wrapping_add(a);
        h[1] = h[1].wrapping_add(b);
        h[2] = h[2].wrapping_add(c);
        h[3] = h[3].wrapping_add(d);
        h[4] = h[4].wrapping_add(e);
        h[5] = h[5].wrapping_add(f);
        h[6] = h[6].wrapping_add(g);
        h[7] = h[7].wrapping_add(hh);
    }

    let mut out = [0u8; 32];
    for (i, word) in h.iter().enumerate() {
        out[4 * i..4 * i + 4].copy_from_slice(&word.to_be_bytes());
    }
    out
}

pub fn sha256_hex(data: &[u8]) -> String {
    let digest = sha256_bytes(data);
    let mut hex = String::with_capacity(64);
    for b in digest {
        use std::fmt::Write;
        let _ = write!(&mut hex, "{b:02x}");
    }
    hex
}

pub fn hmac_sha256(key: &[u8], data: &[u8]) -> [u8; 32] {
    let mut k_block = [0u8; 64];
    if key.len() > 64 {
        let hashed = sha256_bytes(key);
        k_block[..32].copy_from_slice(&hashed);
    } else {
        k_block[..key.len()].copy_from_slice(key);
    }

    let mut ipad = [0x36u8; 64];
    let mut opad = [0x5cu8; 64];
    for i in 0..64 {
        ipad[i] ^= k_block[i];
        opad[i] ^= k_block[i];
    }

    let mut inner_in = Vec::with_capacity(64 + data.len());
    inner_in.extend_from_slice(&ipad);
    inner_in.extend_from_slice(data);
    let inner_hash = sha256_bytes(&inner_in);

    let mut outer_in = [0u8; 96];
    outer_in[..64].copy_from_slice(&opad);
    outer_in[64..].copy_from_slice(&inner_hash);
    let mac = sha256_bytes(&outer_in);
    scrub_bytes(&mut k_block);
    scrub_bytes(&mut ipad);
    scrub_bytes(&mut opad);
    scrub_bytes(&mut outer_in);
    mac
}

pub fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for (&x, &y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

/// Generates cryptographically secure random bytes using the OS CSPRNG across
/// macOS, iOS, Linux, and Windows (`getrandom`). Fails closed if the OS entropy
/// source is unavailable rather than falling back to predictable timestamps.
pub fn os_random_bytes<const N: usize>() -> [u8; N] {
    let mut buf = [0u8; N];
    getrandom::fill(&mut buf).expect("OS cryptographic random number generator failed");
    buf
}

/// Loads or initializes a `0o600` 32-byte device-local vault key used to encrypt
/// session secrets at rest in `cloud_sync.json`. Rejects symlinks.
pub fn load_or_create_vault_key(app_data_dir: &Path) -> AppResult<[u8; 32]> {
    let key_path = app_data_dir.join(".vault_key");
    if let Ok(meta) = fs::symlink_metadata(&key_path) {
        if meta.file_type().is_symlink() {
            return Err(AppError::Validation(
                "Refusing to load vault key through a symbolic link".to_string(),
            ));
        }
        if meta.file_type().is_file() {
            crate::io::restrict_file_permissions(&key_path);
            let mut raw = fs::read(&key_path)?;
            if raw.len() == 32 {
                let mut key = [0u8; 32];
                key.copy_from_slice(&raw);
                scrub_bytes(&mut raw);
                return Ok(key);
            }
            scrub_bytes(&mut raw);
        }
    }

    let key = os_random_bytes::<32>();
    let tmp = app_data_dir.join(".vault_key.tmp");
    fs::write(&tmp, key)?;
    crate::io::restrict_file_permissions(&tmp);
    fs::rename(&tmp, &key_path)?;
    crate::io::restrict_file_permissions(&key_path);
    Ok(key)
}

const SEAL_PREFIX: &str = "enc:v1:";

fn xor_keystream(enc_key: &[u8; 32], nonce: &[u8; 16], data: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(data.len());
    let mut counter: u32 = 0;
    for chunk in data.chunks(32) {
        let mut block_in = [0u8; 52];
        block_in[..32].copy_from_slice(enc_key);
        block_in[32..48].copy_from_slice(nonce);
        block_in[48..52].copy_from_slice(&counter.to_be_bytes());
        let ks = sha256_bytes(&block_in);
        for (i, &b) in chunk.iter().enumerate() {
            out.push(b ^ ks[i]);
        }
        counter = counter.wrapping_add(1);
    }
    out
}

/// Authenticated Encrypt-then-MAC (`SHA-256-CTR` + `HMAC-SHA256`) for local secret storage.
pub fn seal_secret(master_key: &[u8; 32], plaintext: &str) -> String {
    let mut enc_key = hmac_sha256(master_key, b"ironlog-enc-v1");
    let mut mac_key = hmac_sha256(master_key, b"ironlog-mac-v1");
    let nonce = os_random_bytes::<16>();
    let ct = xor_keystream(&enc_key, &nonce, plaintext.as_bytes());

    let mut mac_input = Vec::with_capacity(SEAL_PREFIX.len() + 16 + ct.len());
    mac_input.extend_from_slice(SEAL_PREFIX.as_bytes());
    mac_input.extend_from_slice(&nonce);
    mac_input.extend_from_slice(&ct);
    let tag = hmac_sha256(&mac_key, &mac_input);
    scrub_bytes(&mut enc_key);
    scrub_bytes(&mut mac_key);

    format!(
        "{SEAL_PREFIX}{}.{}.{}",
        encode_base64(&nonce),
        encode_base64(&ct),
        encode_base64(&tag)
    )
}

/// Decrypts an authenticated secret. Legacy unencrypted strings (without `enc:v1:`)
/// are returned as `(plaintext, true)` so callers can transparently migrate them to disk.
pub fn open_secret(master_key: &[u8; 32], stored: &str) -> Result<(String, bool), &'static str> {
    let Some(rest) = stored.strip_prefix(SEAL_PREFIX) else {
        return Ok((stored.to_string(), true));
    };

    let mut parts = rest.split('.');
    let (Some(n_b64), Some(ct_b64), Some(tag_b64), None) =
        (parts.next(), parts.next(), parts.next(), parts.next())
    else {
        return Err("Malformed encrypted secret envelope");
    };

    let nonce_vec = decode_base64(n_b64).ok_or("Invalid nonce base64")?;
    if nonce_vec.len() != 16 {
        return Err("Invalid nonce length");
    }
    let mut nonce = [0u8; 16];
    nonce.copy_from_slice(&nonce_vec);

    let ct = decode_base64(ct_b64).ok_or("Invalid ciphertext base64")?;
    let tag = decode_base64(tag_b64).ok_or("Invalid MAC tag base64")?;

    let mut mac_key = hmac_sha256(master_key, b"ironlog-mac-v1");
    let mut mac_input = Vec::with_capacity(SEAL_PREFIX.len() + 16 + ct.len());
    mac_input.extend_from_slice(SEAL_PREFIX.as_bytes());
    mac_input.extend_from_slice(&nonce);
    mac_input.extend_from_slice(&ct);
    let expected_tag = hmac_sha256(&mac_key, &mac_input);
    scrub_bytes(&mut mac_key);

    if !constant_time_eq(&expected_tag, &tag) {
        return Err("Encrypted secret failed authentication check");
    }

    let mut enc_key = hmac_sha256(master_key, b"ironlog-enc-v1");
    let pt_bytes = xor_keystream(&enc_key, &nonce, &ct);
    scrub_bytes(&mut enc_key);
    let pt = String::from_utf8(pt_bytes).map_err(|_| "Decrypted secret is not valid UTF-8")?;
    Ok((pt, false))
}

pub const BACKUP_ENVELOPE_FORMAT: &str = "ironlog-encrypted-v1";
pub const BACKUP_KDF_NAME: &str = "pbkdf2-hmac-sha256";
pub const PBKDF2_BACKUP_ITERATIONS: u32 = 150_000;
const MIN_PBKDF2_ITERATIONS: u32 = 10_000;
const MAX_PBKDF2_ITERATIONS: u32 = 1_000_000;

/// RFC 2898 PBKDF2-HMAC-SHA256 deriving a 32-byte key (1 block, `dkLen = 32`).
pub fn pbkdf2_hmac_sha256(password: &[u8], salt: &[u8], iterations: u32) -> [u8; 32] {
    let mut salt_block = Vec::with_capacity(salt.len() + 4);
    salt_block.extend_from_slice(salt);
    salt_block.extend_from_slice(&1u32.to_be_bytes());

    let mut u = hmac_sha256(password, &salt_block);
    let mut out = u;
    for _ in 1..iterations {
        u = hmac_sha256(password, &u);
        for i in 0..32 {
            out[i] ^= u[i];
        }
    }
    scrub_bytes(&mut u);
    out
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EncryptedBackupEnvelope {
    pub format: String,
    pub kdf: String,
    pub iterations: u32,
    pub salt: String,
    pub payload: String,
}

pub fn encrypt_backup_json(plaintext_json: &str, passphrase: &str) -> AppResult<String> {
    encrypt_backup_json_with_iterations(plaintext_json, passphrase, PBKDF2_BACKUP_ITERATIONS)
}

fn encrypt_backup_json_with_iterations(
    plaintext_json: &str,
    passphrase: &str,
    iterations: u32,
) -> AppResult<String> {
    if passphrase.len() < 8 {
        return Err(AppError::Validation(
            "Backup encryption passphrase must be at least 8 characters".to_string(),
        ));
    }
    let salt = os_random_bytes::<16>();
    let mut derived = pbkdf2_hmac_sha256(passphrase.as_bytes(), &salt, iterations);
    let payload = seal_secret(&derived, plaintext_json);
    scrub_bytes(&mut derived);

    let envelope = EncryptedBackupEnvelope {
        format: BACKUP_ENVELOPE_FORMAT.to_string(),
        kdf: BACKUP_KDF_NAME.to_string(),
        iterations,
        salt: encode_base64(&salt),
        payload,
    };
    Ok(serde_json::to_string_pretty(&envelope)?)
}

pub fn is_encrypted_backup_json(raw: &str) -> bool {
    serde_json::from_str::<serde_json::Value>(raw)
        .ok()
        .and_then(|v| v.get("format").and_then(|f| f.as_str()).map(|s| s == BACKUP_ENVELOPE_FORMAT))
        .unwrap_or(false)
}

pub fn decrypt_backup_json(raw: &str, passphrase: &str) -> AppResult<String> {
    if passphrase.is_empty() {
        return Err(AppError::Validation(
            "This backup is encrypted. Enter its passphrase to decrypt and import.".to_string(),
        ));
    }
    let envelope: EncryptedBackupEnvelope = serde_json::from_str(raw).map_err(|_| {
        AppError::Validation("Malformed encrypted backup envelope".to_string())
    })?;
    if envelope.format != BACKUP_ENVELOPE_FORMAT || envelope.kdf != BACKUP_KDF_NAME {
        return Err(AppError::Validation(
            "Unsupported encrypted backup format or KDF".to_string(),
        ));
    }
    if !(MIN_PBKDF2_ITERATIONS..=MAX_PBKDF2_ITERATIONS).contains(&envelope.iterations) {
        return Err(AppError::Validation(
            "Encrypted backup KDF iteration count is outside safe bounds".to_string(),
        ));
    }
    let salt = decode_base64(&envelope.salt)
        .filter(|s| s.len() == 16)
        .ok_or_else(|| AppError::Validation("Invalid encrypted backup salt".to_string()))?;

    let mut derived = pbkdf2_hmac_sha256(passphrase.as_bytes(), &salt, envelope.iterations);
    let opened = open_secret(&derived, &envelope.payload);
    scrub_bytes(&mut derived);

    match opened {
        Ok((plaintext, false)) => Ok(plaintext),
        _ => Err(AppError::Validation(
            "Incorrect backup passphrase or tampered encrypted backup file.".to_string(),
        )),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pbkdf2_hmac_sha256_matches_known_vectors() {
        // Known PBKDF2-HMAC-SHA256 vector: password="password", salt="salt", c=1
        let dk1 = pbkdf2_hmac_sha256(b"password", b"salt", 1);
        let hex1: String = dk1.iter().map(|b| format!("{b:02x}")).collect();
        assert_eq!(
            hex1,
            "120fb6cffcf8b32c43e7225256c4f837a86548c92ccc35480805987cb70be17b"
        );

        // Known PBKDF2-HMAC-SHA256 vector: password="password", salt="salt", c=2
        let dk2 = pbkdf2_hmac_sha256(b"password", b"salt", 2);
        let hex2: String = dk2.iter().map(|b| format!("{b:02x}")).collect();
        assert_eq!(
            hex2,
            "ae4d0c95af6b46d32d0adff928f06dd02a303f8ef3c251dfd6e2d85a95474c43"
        );
    }

    #[test]
    fn encrypted_backup_roundtrip_and_wrong_passphrase_rejected() {
        let sample = r#"{"schemaVersion":1,"workouts":[{"title":"Push Day"}]}"#;
        let encrypted =
            encrypt_backup_json_with_iterations(sample, "StrongPassphrase123!", 10_000).unwrap();
        assert!(is_encrypted_backup_json(&encrypted));
        assert!(!encrypted.contains("Push Day"));

        let decrypted = decrypt_backup_json(&encrypted, "StrongPassphrase123!").unwrap();
        assert_eq!(decrypted, sample);

        assert!(decrypt_backup_json(&encrypted, "WrongPassphrase!").is_err());
        assert!(decrypt_backup_json(&encrypted, "").is_err());
    }

    #[test]
    fn os_random_bytes_generates_distinct_high_entropy_outputs() {
        let a = os_random_bytes::<32>();
        let b = os_random_bytes::<32>();
        assert_ne!(a, b);
        assert_ne!(a, [0u8; 32]);
    }

    #[test]
    fn load_or_create_vault_key_rejects_symlinks() {
        let temp_dir =
            std::env::temp_dir().join(format!("ironlog-vault-test-{}", uuid::Uuid::now_v7()));
        fs::create_dir_all(&temp_dir).unwrap();
        let k1 = load_or_create_vault_key(&temp_dir).unwrap();
        let k2 = load_or_create_vault_key(&temp_dir).unwrap();
        assert_eq!(k1, k2);

        #[cfg(unix)]
        {
            let link_dir =
                std::env::temp_dir().join(format!("ironlog-vault-link-{}", uuid::Uuid::now_v7()));
            fs::create_dir_all(&link_dir).unwrap();
            std::os::unix::fs::symlink(temp_dir.join(".vault_key"), link_dir.join(".vault_key"))
                .unwrap();
            assert!(load_or_create_vault_key(&link_dir).is_err());
            let _ = fs::remove_dir_all(&link_dir);
        }

        let _ = fs::remove_dir_all(&temp_dir);
    }

    #[test]
    fn hmac_sha256_matches_rfc4231_vector() {
        // RFC 4231 Test Case 2: key = "Jefe", data = "what do ya want for nothing?"
        let mac = hmac_sha256(b"Jefe", b"what do ya want for nothing?");
        let mut hex = String::with_capacity(64);
        for b in mac {
            use std::fmt::Write;
            let _ = write!(&mut hex, "{b:02x}");
        }
        assert_eq!(
            hex,
            "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843"
        );
    }

    #[test]
    fn seal_and_open_secret_authenticates_and_detects_tampering() {
        let key = [0x42u8; 32];
        let token = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.payload.sig";
        let sealed = seal_secret(&key, token);
        assert!(sealed.starts_with("enc:v1:"));
        assert!(!sealed.contains("eyJhbGci"));

        let (opened, was_legacy) = open_secret(&key, &sealed).expect("decrypt");
        assert_eq!(opened, token);
        assert!(!was_legacy);

        // Wrong key must fail authentication
        let wrong_key = [0x99u8; 32];
        assert!(open_secret(&wrong_key, &sealed).is_err());

        // Tampered ciphertext must fail authentication
        let mut tampered = sealed.clone();
        let last = tampered.pop().unwrap();
        tampered.push(if last == 'A' { 'B' } else { 'A' });
        assert!(open_secret(&key, &tampered).is_err());
    }
}
