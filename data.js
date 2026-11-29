// Midway Now — prototype seed data.
// Single data object so a real backend can replace this file later.
// Source: the pilot event Jerry entered in the (now deleted) Polsia build.
// Gaps are intentional and honest: see README.md "Known data gaps".
window.MIDWAY_DATA = {
  company: "Paul Maurer Shows",
  event: {
    name: "Seattle Downtown Christmas Market",
    tagline: { en: "The midway, updated live.", es: "La feria, actualizada en vivo." },
    opens: "Nov 19, 2026",
    closes: "Dec 27, 2026"
  },
  // Crew roster for the name picker in the crew view (no sign-in in the
  // prototype — the picker just stamps each status change with a name in
  // the sync log). Edit names here.
  crew: ["Jerry", "Daniel", "Ariana"],
  // status: "open" | "down" | "closed"  (crew can change these in the crew view)
  rides: [
    { id: "carousel", name: "Carousel", heightRequirement: null, status: "open" }
    // heightRequirement was left blank in the source build — shown as "—".
  ],
  // No food stands were ever entered in the source build — honest empty state.
  foodStands: [
    // { name: "Example Stand", items: [ { name: "Corn dog", price: "$0.00" } ] }
  ],
  shows: [
    { name: { en: "Friday–Sunday", es: "Viernes a domingo" }, starts: { en: "from Nov 27 · 11:30 AM", es: "desde el 27 de nov · 11:30" } },
    { name: { en: "Monday–Friday", es: "Lunes a viernes" }, starts: { en: "from Nov 29 · 4:00 PM", es: "desde el 29 de nov · 16:00" } }
  ],
  grounds: [
    { key: "restrooms", value: { en: "In main building", es: "En el edificio principal" } },
    { key: "firstAid", value: { en: "At main building", es: "En el edificio principal" } },
    { key: "lostFound", value: { en: "At information booth", es: "En el puesto de información" } }
  ]
};
