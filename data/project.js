/* =========================================================================
   UMEED-E-SEHAR — SITE DATA
   -------------------------------------------------------------------------
   This is the ONE file you edit to update the website.
   Change a value, save, and re-upload the folder. Nothing else needs editing.

   Rules that keep it from breaking:
   - Keep the quotation marks "like this" around text.
   - Keep the commas at the end of each line.
   - Numbers have NO quotes and NO commas:  57450   (not "57,450")
   - Leave a value as "" (empty) to hide it.
   ========================================================================= */

window.projectData = {

  /* 1) PREVIEW MODE -------------------------------------------------------
     While this is true, a banner tells visitors that the figures on the page
     are samples. Set it to false when you have entered your real information. */
  isSample: true,

  /* 2) MONEY --------------------------------------------------------------- */
  totalRaised: 0,        // total collected so far, in rupees
  fundraisingGoal: 99999,    // the target you are aiming for
  lastUpdated: "2026-09-20", // date you last changed the figures (YYYY-MM-DD)

  /* 3) WHERE THE MONEY GOES ------------------------------------------------
     allocated = the amount set aside for this purpose
     used      = the amount already spent on it
     Add, remove or rename rows freely. */
  funds: [
    { name: "Food & essentials",  allocated: 25000, used: 0 },
    { name: "Education",          allocated: 20000, used: 0 },
    { name: "Community support",  allocated: 15000, used: 0  }
  ],

  /* 4) RECENT IMPACT --------------------------------------------------------
     One entry per use of funds. Newest first.
     date, image and imageAlt are optional (use "" to skip).
     Put photos in assets/project-images/ and write e.g. "assets/project-images/food.jpg" */
  impactUpdates: [
    {
      amount: 1000,
      title: "Food packages",
      description: "Sample entry. Replace with what was bought, how many people it reached, and where.",
      date: "",
      image: "",
      imageAlt: ""
    },
    {
      amount: 12000,
      title: "Educational support",
      description: "Sample entry. Replace with what was provided and how many students were supported.",
      date: "",
      image: "",
      imageAlt: ""
    }
  ],

  /* 5) HOW PEOPLE CAN DONATE ------------------------------------------------ */
  payment: {
    method: "NayaPay",
    accountName: "Syed Ali Raza",
    accountId: "03236620640",
    qrImage: "assets/qr-code.png"     // your real QR code, already included
  },

  /* 6) ABOUT & CONTACT --------------------------------------------------------
     affiliation: your school / university / society, e.g. "Students of ___".
     instagram: just the username, without the @ (e.g. "umeedesehar"). */
  affiliation: "",
  team: [
    { name: "Syed Ali Raza", role: "Volunteer" },
    { name: "Shireen Syed", role: "Volunteer" },
    { name: "shehryar Hassan", role: "Volunteer" },
    { name: "Mustafa Tiwana", role: "Volunteer" },
    { name: "Ameen bin Umar", role: "Volunteer" }
  ],
  contact: {
    email: "",       // e.g. "projectumeedesehar@outlook.com"
    instagram: "",   // e.g. "umeedesehar"
    phone: ""        // optional
  },

  /* 7) HERO PHOTO (optional) ------------------------------------------------
     Leave empty to keep the sunrise drawing. When you have a good real photo,
     put it in assets/ and write its path here, e.g. "assets/hero.jpg". */
  heroImage: "",
  heroImageAlt: ""
};
