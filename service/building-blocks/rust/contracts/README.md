# sensepath-contracts (Rust)

Rust types generated from [`service/contracts/proto`](../../../contracts/proto) with
[prost](https://github.com/tokio-rs/prost), used by the Rust services (media).

Code is generated at build time by `build.rs`; `protoc` comes from the `protoc-bin-vendored`
crate, so nothing extra has to be installed. A new proto package appears automatically as a
module (`sensepath_contracts::<service>::v1`).

```bash
cargo test
```

```rust
use prost_types::Any;
use sensepath_contracts::{common::v1::EventEnvelope, identity::v1::UserRegistered};

let payload = Any::from_msg(&UserRegistered::default())?; // type.googleapis.com/sensepath.identity.v1.UserRegistered
```
