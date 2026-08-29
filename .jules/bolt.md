## 2026-08-18 - [Optimize Product Fallback Search]
**Learning:** Fetching all documents using `Product.find({}).lean()` into memory when only IDs are needed for filtering causes a massive O(N) memory bottleneck and CPU overhead.
**Action:** Use projection like `Product.find({}, { _id: 1 }).lean()` to limit the data loaded into memory, and fetch the full document using `findById` only if a match is found.
