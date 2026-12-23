/* OODS Ceramics — site settings. Fill these in; empty values are simply not shown. */
window.OODS_CONFIG = {
  company: "OODS Ceramics",
  tagline: "Luxury tiles for floors and walls.",
  hero: "images/products/OC-1321_r.jpg",        // big picture at the top of the home page; leave "" to show a different room each day
  heroSecond: "images/products/OC-1328_r.jpg",  // picture beside "Try a tile in your own room"; leave "" for a different one each day
  phone: "",      // shown in the footer, e.g. "+91 98765 43210"
  whatsapp: "919843139200",   // digits only with country code, e.g. "919876543210". Once this is filled in, the "Chat on WhatsApp" button appears on every page
  email: "sales@oods.shop",      // shown in the footer; the contact page offers "Send by email" while this is filled in
  address: "",    // showroom or office address: shown in the footer and on the contact page
  hours: "",      // shown on the contact page, e.g. "Mon to Sat, 9:30 am to 7 pm"
  // What a customer must fill in before an enquiry can be sent ("kind" is the "I am a" box). On WhatsApp the email
  // address is optional; for "Send by email" it is needed, because that is where the reply goes.
  // Take a word out to make that box optional. Company and city are always optional.
  enquiryNeeds: { whatsapp: ["name", "phone", "kind"], email: ["name", "phone", "email", "kind"] },
  // The sales team's own system. When a customer presses "Open WhatsApp" or "Send on WhatsApp", a copy of the enquiry
  // goes there too, so it is on record even if the message is never sent. "Send by email" on the contact page sends the
  // enquiry there straight from the page, with no email program opening.
  // Leave "" and nothing is sent there: WhatsApp works the same, and "Send by email" opens the customer's email program.
  desk: "https://admin.oods.shop/functions/v1/enquiry"
};
