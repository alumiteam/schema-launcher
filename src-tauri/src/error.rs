use std::fmt::Display;

pub fn coded_error(code: &str, message: &str, cause: Option<&dyn Display>) -> String {
    match cause {
        Some(err) => format!("[{code}] {message}: {err}"),
        None => format!("[{code}] {message}"),
    }
}
