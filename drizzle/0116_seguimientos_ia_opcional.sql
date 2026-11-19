-- Seguimientos (retargeting / inactividad) con texto fijo por defecto: agent_profile.followup_ai (default false).
-- La IA solo reescribe el seguimiento si el negocio lo enciende. Antes se reescribía siempre cuando había proveedor de IA.
-- Reversa manual: ALTER TABLE agent_profile DROP COLUMN followup_ai;
ALTER TABLE "agent_profile" ADD COLUMN IF NOT EXISTS "followup_ai" boolean DEFAULT false NOT NULL;
