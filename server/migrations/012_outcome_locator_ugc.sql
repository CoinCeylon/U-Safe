-- UGC-only outcome blob locator (M080).
-- For staff-involved complaints, the UGC seals the outcome with both the
-- UGC-only key (so the UGC can read it) and the community key (so students
-- can read it). The university never sees the outcome text for staff-involved
-- complaints; it sees only the redacted row with the new status.
ALTER TABLE ml_complaints ADD COLUMN outcome_locator_ugc TEXT;
