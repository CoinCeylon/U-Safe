use aiken/crypto.{blake2b_224}
use aiken/primitive/bytearray

/// CIP-68 (100) reference token prefix.
pub const cip68_ref_prefix: ByteArray = #"000643b0"

/// CIP-68 (222) user token prefix.
pub const cip68_user_prefix: ByteArray = #"000de140"

/// Derives a <=28-byte CIP-68 asset-name suffix from a university identifier.
pub fn university_token_suffix(university_id: ByteArray) -> ByteArray {
  if bytearray.length(university_id) <= 28 {
    university_id
  } else {
    blake2b_224(university_id)
  }
}

/// Full CIP-68 (100) reference asset name for a university.
pub fn ref_asset_name(university_id: ByteArray) -> ByteArray {
  bytearray.concat(cip68_ref_prefix, university_token_suffix(university_id))
}

/// Full CIP-68 (222) user asset name for a university.
pub fn user_asset_name(university_id: ByteArray) -> ByteArray {
  bytearray.concat(cip68_user_prefix, university_token_suffix(university_id))
}
