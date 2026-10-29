fn main() {
    // Icons are embedded at build time (exe resource, window icon), but
    // tauri-build doesn't watch them — without this a new icon needs `cargo clean`
    println!("cargo:rerun-if-changed=icons");
    tauri_build::build()
}
