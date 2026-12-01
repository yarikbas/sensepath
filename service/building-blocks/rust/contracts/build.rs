//! Generates Rust types from service/contracts/proto at build time.
//! protoc comes from the protoc-bin-vendored crate, so nothing has to be installed.

use std::path::PathBuf;

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let proto_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../../contracts/proto");
    let mut protos = Vec::new();
    collect_protos(&proto_dir, &mut protos)?;
    protos.sort();

    // SAFETY: build scripts are single-threaded; prost-build reads PROTOC from the environment.
    unsafe { std::env::set_var("PROTOC", protoc_bin_vendored::protoc_bin_path()?) };

    println!("cargo:rerun-if-changed={}", proto_dir.display());
    prost_build::Config::new()
        // Lets Any::from_msg / to_msg work and writes the same type URLs as C# and Python.
        .enable_type_names()
        .type_name_domain(["."], "type.googleapis.com")
        // One file with the nested module tree, so new proto packages need no code change.
        .include_file("_includes.rs")
        .compile_protos(&protos, &[proto_dir])?;
    Ok(())
}

fn collect_protos(dir: &std::path::Path, out: &mut Vec<PathBuf>) -> std::io::Result<()> {
    for entry in std::fs::read_dir(dir)? {
        let path = entry?.path();
        if path.is_dir() {
            collect_protos(&path, out)?;
        } else if path.extension().is_some_and(|e| e == "proto") {
            out.push(path);
        }
    }
    Ok(())
}
