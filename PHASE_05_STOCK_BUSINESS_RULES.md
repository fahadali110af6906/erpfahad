# PHASE 05 STOCK BUSINESS RULES

1. **Authoritative Unit:** Physical inventory is stored strictly as **integers** representing individual shoe pairs per `(design, color, location, size)` where `size ∈ {36, 37, 38, 39, 40, 41}`. No floating-point quantities allowed.
2. **Zero Double-Counting of Packing Equivalents:**
   - `6-Pair` and `12-Pair` availability are **alternative packing possibilities** derived live from the same physical size-pair inventory — **never** stored independently or added together.
   - Let `minQty = min(q36, q37, q38, q39, q40, q41)` and `totalPairs = q36 + q37 + q38 + q39 + q40 + q41`:
     - `complete6PairEquiv = minQty`
     - `complete12PairEquiv = floor(minQty / 2)`
     - `incompletePairsRemaining = totalPairs - (complete6PairEquiv * 6)`
   - Example: `2` pairs in every size `36–41` → `12` total pairs → **either** `2` six-pair sets **OR** `1` twelve-pair set (`0` incomplete pairs).
3. **Complete Packet Expansion:**
   - `10 × 6-Pair` = `10` pairs in each size `36–41` (`60` pairs total).
   - `5 × 12-Pair` = `10` pairs in each size `36–41` (`60` pairs total).
4. **Incomplete Stock Preservation:**
   - Adjustments (damage, wastage, physical count correction) that create uneven sizes retain the exact physical pair counts and surface leftover pairs as `incompletePairsRemaining`.
   - Incomplete pairs are never silently converted into complete packets.
5. **No Negative Stock:**
   - Any decrease or transfer exceeding available stock at the source location is rejected atomically.
6. **Immutability & Audit Trail:**
   - Posted `stock_transactions` and `stock_transaction_lines` are **never** deleted or modified.
   - Duplicate opening stock references are rejected via `UNIQUE` constraint.
7. **Owner Authorization (Main Process Enforced):**
   - Opening stock entries and stock adjustments require trusted `owner` authorization verified inside the Electron main process (never trusting renderer-supplied role flags).
8. **Separate Locations:**
   - Initial locations: `SHOP` (`Main Shop`) and `WAREHOUSE` (`Main Warehouse`).
   - Transfers atomically decrease source and increase destination under one shared reference number; if either side fails, neither posts.
