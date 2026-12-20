/* =========================================================================
   UMEED-E-SEHAR — SITE DATA
   -------------------------------------------------------------------------
   Edit this file to update the goal, fallback total, payment details, team,
   or contact links. Keep quotation marks around text and commas after lines.
   Numbers have NO quotes and NO commas (e.g. 100000, not "100,000").
   Leave a text value as "" to hide it.
   ========================================================================= */

window.projectData = {
  /* Fallback total shown ONLY if the live backend is unreachable or opened from Finder.
     The live site automatically replaces this with the real server total. */
  totalRaised: 190824,

  /* Fundraising goal in Rupees (includes everything raised so far). */
  fundraisingGoal: 200000,

  /* How supporters donate */
  payment: {
    method: "NayaPay",
    accountName: "Syed Ali Raza",
    accountId: "03236620640",
    qrImage: "assets/qr-code.webp",
  },

  /* Optional school / university / society subtitle (leave "" to hide) */
  affiliation: "",

  /* Team members shown in the Team section */
  team: [
    { name: "Syed Ali Raza" },
    { name: "Shireen Syed" },
    { name: "Shehryar Hassan" },
    { name: "Mustafa Tiwana" },
    { name: "Ameen bin Umar" },
  ],

  /* Public footer contact links (leave "" to hide) */
  contact: {
    email: "",
    instagram: "umeedesehar2026",
  },
};
