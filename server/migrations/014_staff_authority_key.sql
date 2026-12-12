-- Midnight authority public key (M113). Hex-encoded keccak256(secret) produced
-- by the staff member's browser and registered by an admin. The secret never
-- leaves the browser; only this public key is stored.
ALTER TABLE staff ADD COLUMN authority_public_key TEXT;
