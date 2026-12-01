//! Rust types generated from `service/contracts/proto`.
//!
//! ```
//! use sensepath_contracts::identity::v1::UserRegistered;
//! let event = UserRegistered { user_id: "u1".into(), ..Default::default() };
//! assert_eq!(event.user_id, "u1");
//! ```

mod generated {
    include!(concat!(env!("OUT_DIR"), "/_includes.rs"));
}

pub use generated::sensepath::*;
