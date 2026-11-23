-- Default model used at generation time (pick one from the model list of that config)
ALTER TABLE ai_service_configs ADD COLUMN default_model TEXT;
