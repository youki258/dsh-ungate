const SLOT_ROWS = [
  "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",
  "cKpq2heZkNs="
];

export const SLOT = SLOT_ROWS.join("");
export const MASK = "vp9NpoAMu4L9gC7hn10QVQ==";
export const TAG = "G3+nseDLn3Izx5Nl7pSISw==";
export const IV = "c1RdOERTJ3jVFwnJ";
