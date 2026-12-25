-- Default Discord role mappings. Role IDs are intentionally empty: the King /
-- Super Administrator sets the real Discord role ID for each mapping in
-- Admin -> Settings after deployment. Labels and keys are fixed because the
-- role reconciliation logic uses the keys.
INSERT OR IGNORE INTO discord_role_mappings (key, label, description, role_id, updated_at) VALUES
  ('citizen', 'Eelamese Citizen', 'Assigned to people whose citizenship application is approved.', NULL, '2026-01-01T00:00:00.000Z'),
  ('permanent_resident', 'Permanent Resident', 'Assigned to people with an active Permanent Residency record.', NULL, '2026-01-01T00:00:00.000Z'),
  ('visitor', 'Visitor', 'Assigned to holders of an active Visitor Visa.', NULL, '2026-01-01T00:00:00.000Z'),
  ('business_visitor', 'Business Visitor', 'Assigned to holders of an active Business Visa.', NULL, '2026-01-01T00:00:00.000Z'),
  ('diplomat', 'Diplomat', 'Assigned to holders of an active Diplomatic Visa.', NULL, '2026-01-01T00:00:00.000Z'),
  ('authorised_worker', 'Authorised Worker', 'Assigned to holders of an active Work Permit.', NULL, '2026-01-01T00:00:00.000Z'),
  ('immigration_officer', 'Immigration Officer', 'Assigned to users with officer permission level 2 or higher.', NULL, '2026-01-01T00:00:00.000Z');
