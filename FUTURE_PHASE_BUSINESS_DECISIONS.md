# FUTURE PHASE BUSINESS DECISIONS (Owner-Locked)

> Recorded during **Phase 07 — Stabilization, Testing & Backup Recovery**.  
> These modules are **NOT** implemented in Phase 07. Decisions below govern future phases (Customer Claims, Repair Management, Clearance Sales & Factory Recovery).

## Unified Account Rule
- **Factory and Artisan/Worker are the SAME account (`factories.id`).** Never create separate artisan accounts.

## Locked Owner Decisions
1. **Returned defective shoes (Customer Claims):** **Option B** — Physically return defective shoes to the responsible factory after owner-approved claim deduction.
2. **Customer claim deduction amount:** **Option B** — Deduct the normal wholesale selling price per pair from the responsible factory's account.
3. **Repair cost bearer:** **Option A** — Always paid by the responsible factory.
4. **After repair destination:** **Option A** — Return repaired shoes directly to the customer (never automatically added to sellable stock).
5. **Clearance sale packing units:** **Option A** — Only complete **6-pair packets** and **12-pair items** (preserves the Strict Packing Model everywhere; no loose-pair clearance exception).
6. **Clearance factory recovery baseline:** **Option A** — Purchase cost minus clearance sale price, with recovery never below zero (`max(0, purchase_cost - clearance_sale_price)`).
