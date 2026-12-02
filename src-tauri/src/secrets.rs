//! Windows user-bound encryption. No plaintext fallback on other platforms.
use crate::db::Result;

#[cfg(windows)]
fn transform(bytes: &[u8], encrypt: bool) -> Result<Vec<u8>> {
    use std::{ffi::c_void, ptr};
    use windows_sys::Win32::{
        Foundation::LocalFree,
        Security::Cryptography::{
            CryptProtectData, CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
        },
    };
    if bytes.is_empty() {
        return Ok(vec![]);
    }
    let input = CRYPT_INTEGER_BLOB {
        cbData: bytes.len().try_into().map_err(|_| "密钥过长")?,
        pbData: bytes.as_ptr() as *mut u8,
    };
    let mut output = CRYPT_INTEGER_BLOB {
        cbData: 0,
        pbData: ptr::null_mut(),
    };
    // Both DPAPI entry points allocate output through LocalAlloc.
    unsafe {
        let success = if encrypt {
            CryptProtectData(
                &input,
                ptr::null(),
                ptr::null(),
                ptr::null(),
                ptr::null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut output,
            )
        } else {
            CryptUnprotectData(
                &input,
                ptr::null_mut(),
                ptr::null(),
                ptr::null(),
                ptr::null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut output,
            )
        };
        if success == 0 {
            return Err(if encrypt {
                "无法加密 API Key"
            } else {
                "无法解密 API Key，请在当前 Windows 账户重新输入"
            }
            .into());
        }
        let result = std::slice::from_raw_parts(output.pbData, output.cbData as usize).to_vec();
        if !encrypt {
            use zeroize::Zeroize;
            std::slice::from_raw_parts_mut(output.pbData, output.cbData as usize).zeroize();
        }
        LocalFree(output.pbData as *mut c_void);
        Ok(result)
    }
}
pub fn protect(value: &str) -> Result<Vec<u8>> {
    #[cfg(windows)]
    {
        transform(value.as_bytes(), true)
    }
    #[cfg(not(windows))]
    {
        if value.is_empty() {
            Ok(vec![])
        } else {
            Err("当前平台尚未接入安全密钥存储".into())
        }
    }
}
pub fn unprotect(value: &[u8]) -> Result<zeroize::Zeroizing<String>> {
    #[cfg(windows)]
    {
        let bytes = zeroize::Zeroizing::new(transform(value, false)?);
        String::from_utf8(bytes.to_vec())
            .map(zeroize::Zeroizing::new)
            .map_err(|_| "密钥数据无效，请重新输入".into())
    }
    #[cfg(not(windows))]
    {
        if value.is_empty() {
            Ok(zeroize::Zeroizing::new(String::new()))
        } else {
            Err("当前平台尚未接入安全密钥存储".into())
        }
    }
}
