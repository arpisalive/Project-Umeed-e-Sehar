/* =========================================================================
   UMEED-E-SEHAR — FIELD REPORTS (EVIDENCE)
   -------------------------------------------------------------------------
   To add a report, add an object to `collections` below and place resized
   photos (<= 1600 px wide) in assets/evidence/<slug>/ and redacted receipts
   in assets/receipts/.
   PRIVACY RULE: Never publish children's names, close-up identifiable faces
   without consent, identity documents, donor details, or unredacted card slips.
   ========================================================================= */

window.evidenceData = {
  collections: [
    {
      slug: "sos-rawalpindi-second-visit",
      title: "Second visit — SOS Home, Rawalpindi",
      date: "2026-10-25",
      summary:
        "Our second field visit to the SOS home in Rawalpindi, bringing snacks, biscuits, mango juice, and disposable glasses for the children. Both redacted store receipts from the day are published below.",
      amount: 4756,
      details: {
        Activity: "Snacks, biscuits & mango juice",
        Location: "SOS Home, Rawalpindi",
        Store: "Punjab Cash & Carry, Bahria Town Phase 4",
      },
      photos: [
        {
          src: "assets/receipts/receipt-2026-10-25-snacks.webp",
          thumb: "assets/receipts/receipt-2026-10-25-snacks-thumb.webp",
          alt: "Redacted Punjab Cash and Carry receipt dated 25 October 2026 totalling Rs. 4,195 for snacks, biscuits, and mango juice",
          caption: "Punjab Cash & Carry receipt — Rs. 4,195 (cardholder name and card details redacted).",
          width: 576,
          height: 1024,
        },
        {
          src: "assets/receipts/receipt-2026-10-25-cups.webp",
          alt: "Redacted Punjab Cash and Carry receipt dated 25 October 2026 totalling Rs. 561 for disposable glasses",
          caption: "Punjab Cash & Carry receipt — Rs. 561 for disposable glasses (payment slip redacted).",
          width: 576,
          height: 1024,
        },
      ],
      documents: [
        { label: "Store receipt 1 — 25 Oct 2026, Rs. 4,195 (redacted)", url: "assets/receipts/receipt-2026-10-25-snacks.webp" },
        { label: "Store receipt 2 — 25 Oct 2026, Rs. 561 (redacted)", url: "assets/receipts/receipt-2026-10-25-cups.webp" },
      ],
    },
    {
      slug: "sos-rawalpindi-first-visit",
      title: "First visit — SOS Home, Rawalpindi",
      date: "2026-10-16",
      summary:
        "Our first field visit to the SOS home in Rawalpindi, providing snacks, fruit juices, cakes, paper cups, and bags for the children. The full itemized store receipt is published below.",
      amount: 7548,
      details: {
        Activity: "Snacks, fruit drinks, cakes & cups",
        Location: "SOS Home, Rawalpindi",
        Store: "Imtiaz",
      },
      photos: [
        {
          src: "assets/receipts/receipt-2026-10-16-imtiaz.webp",
          thumb: "assets/receipts/receipt-2026-10-16-imtiaz-thumb.webp",
          alt: "Redacted Imtiaz store receipt dated 16 October 2026 totalling Rs. 7,548 for snacks, juices, cakes, and paper cups",
          caption: "Imtiaz store receipt — Rs. 7,548 (rotated upright; cashier details redacted).",
          width: 576,
          height: 1024,
        },
      ],
      documents: [
        { label: "Store receipt — 16 Oct 2026, Rs. 7,548 (redacted)", url: "assets/receipts/receipt-2026-10-16-imtiaz.webp" },
      ],
    },
  ],
};
