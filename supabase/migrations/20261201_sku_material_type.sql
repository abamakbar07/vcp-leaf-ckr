-- Material type per SKU (mis. LAMINA, STEM, KROSOK). Dipakai di Order Picking, ASN list (Inbound),
-- pencarian Inventory dan Surat Jalan. Nullable: SKU lama tetap valid tanpa type.
ALTER TABLE public."vcp-op-sku_master"
  ADD COLUMN IF NOT EXISTS material_type TEXT NULL;

CREATE INDEX IF NOT EXISTS idx_vcp_op_sku_master_material_type
  ON public."vcp-op-sku_master" (material_type);
