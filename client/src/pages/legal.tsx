import { ArrowLeft } from "lucide-react";
import { useLocation } from "wouter";
import { usePageTitle } from "@/hooks/use-page-title";

const legalContent: Record<string, { title: string; sections: { heading: string; body: string }[] }> = {
  terms: {
    title: "Terms & Conditions",
    sections: [
      {
        heading: "1. Agreement",
        body: "By purchasing tickets, making a reservation, posting with the ACCESS CAM or attending any After Dark Socials event, you agree to these terms and conditions in full. After Dark Socials reserves the right to update these terms at any time without prior notice.",
      },
      {
        heading: "2. Ticket Purchase",
        body: "All ticket sales are final unless an event is cancelled by After Dark Socials. Tickets are non-transferable and must be presented (digital or printed) upon entry. After Dark Socials is not responsible for lost or stolen tickets.",
      },
      {
        heading: "3. Entry & Conduct",
        body: "After Dark Socials reserves the right to refuse entry or remove any person from the venue for disruptive, aggressive, or inappropriate behaviour. Entry is subject to venue capacity. Being listed on a guest list or holding a ticket does not guarantee entry if venue capacity is reached.",
      },
      {
        heading: "4. Age Restriction",
        body: "All After Dark Socials events are strictly 18+. Valid government-issued photo identification will be required on entry. Guests who cannot provide valid ID will be refused entry with no refund.",
      },
      {
        heading: "5. Liability",
        body: "After Dark Socials is not liable for any personal injury, loss, or damage to property sustained at any event. Attendees attend at their own risk. After Dark Socials is not responsible for the actions of third parties including venue staff, security, or other guests.",
      },
      {
        heading: "6. Event Changes",
        body: "After Dark Socials reserves the right to change event details including lineup, venue, date, and time. In the event of a full cancellation, ticket holders will be notified and a refund process will be initiated.",
      },
      {
        heading: "7. Photography & Media",
        body: "By attending an After Dark Socials event, you agree to being photographed and filmed, and to After Dark Socials using that media on venue screens, our website, our social media pages and in event recaps, without payment. We will ask for your permission before featuring you in a paid advertisement or direct marketing campaign.",
      },
      {
        heading: "8. ACCESS CAM",
        body: "Only post photos and videos you took yourself, and ask the people in them first. You are responsible for what you post and confirm that you have their permission. Do not post anything that is illegal, sexually explicit, violent, hateful, harassing, or that features anyone under 18. We may hide or delete any post, and block further posting, at our discretion.",
      },
      {
        heading: "9. Rights to What You Post",
        body: "You keep ownership of your photos and videos. By posting them, you give After Dark Socials permission, free of charge and without time limit, to store, edit (for example by adding a frame or colour effect), display and share them on venue screens, our website, our social media pages and in event recaps. We will ask for your permission before using them in a paid advertisement or direct marketing campaign. You can ask us to remove a photo or video, and we will decide whether to do so, except where the law requires us to remove it.",
      },
      {
        heading: "10. Privacy",
        body: "Our Privacy Policy, at aftr.events/privacy, explains how we handle your personal information.",
      },
      {
        heading: "11. Contact",
        body: "For any queries regarding these terms, please contact us at afterdarksocials@gmail.com or via WhatsApp at +230 5820 5220.",
      },
    ],
  },
  privacy: {
    title: "Privacy Policy",
    sections: [
      {
        heading: "1. Who We Are",
        body: "After Dark Socials organises events in Mauritius, including AFTR and ACCESS. This policy explains what personal information we collect through our website, our ticket and reservation forms and the ACCESS CAM, and what we do with it.",
      },
      {
        heading: "2. Tickets, Reservations & Enquiries",
        body: "When you request a ticket or reserve a table, we collect the names of the people attending, your phone or WhatsApp number, your email address if you give it, your ticket choice and payment method, and any proof of payment or pass photo you add. When you send an enquiry, we receive what you write to us.",
      },
      {
        heading: "3. ACCESS CAM",
        body: "When you post with the ACCESS CAM, we collect your photo or video (including sound), and the name, Instagram handle and caption if you add them. To limit posts and prevent abuse, we also record a random identifier saved in your browser and your internet (IP) address. We remove location data from what you post. Your camera and microphone are only used while the camera page is open, and nothing is sent to us until you tap Post.",
      },
      {
        heading: "4. Where Your Photos & Videos Appear",
        body: "Approved posts can be shown on the screens at the venue, in the public gallery on our website, and on After Dark Socials' social media pages, with the name and caption you added. Anyone who can see the gallery can view, save and share them. The versions without our frame are only available to our team.",
      },
      {
        heading: "5. How We Use Your Data",
        body: "We use your information to process bookings, issue and check tickets and passes, contact you about your booking and our events, run the event photo wall and gallery, and respond to enquiries. We do not sell or rent your personal information.",
      },
      {
        heading: "6. Who Handles Your Data",
        body: "We use third-party services to run our website and bookings, including website hosting and file storage, spreadsheet and email services, and WhatsApp. They handle your information on our behalf or under their own privacy terms, and may store it outside Mauritius.",
      },
      {
        heading: "7. How Long We Keep It",
        body: "We keep your information only for as long as we need it for the purposes above. Event photos and videos stay in our gallery as a record of the night unless we decide to remove them or the law requires us to.",
      },
      {
        heading: "8. Removal Requests",
        body: "If you posted or appear in a photo or video and would like it taken down, email afterdarksocials@gmail.com with the event, a link or screenshot, and your reason. We review each request and decide whether to remove it, except where the law requires us to. We will promptly remove anything that shows a person under 18, is intimate or degrading, or puts someone's safety at risk. Copies already saved or shared by others are outside our control.",
      },
      {
        heading: "9. Your Rights",
        body: "Under the Mauritius Data Protection Act 2017, you may ask to see, correct or delete your personal data, object to how it is used, or withdraw your consent, subject to the conditions and exceptions in that Act. Contact us at afterdarksocials@gmail.com. You may also complain to the Data Protection Office of Mauritius.",
      },
      {
        heading: "10. Cookies & Browser Storage",
        body: "Our website uses a cookie to keep our staff signed in, and your browser's storage to remember things such as your ACCESS CAM name. You can clear these in your browser settings.",
      },
      {
        heading: "11. Contact",
        body: "For any privacy-related queries, please contact us at afterdarksocials@gmail.com.",
      },
    ],
  },
  refund: {
    title: "Refund Policy",
    sections: [
      {
        heading: "1. General Policy",
        body: "All ticket sales are final. After Dark Socials does not offer refunds or exchanges for change of mind, personal scheduling conflicts, or failure to present valid identification at entry.",
      },
      {
        heading: "2. Event Cancellation",
        body: "In the event that After Dark Socials cancels an event entirely, all ticket holders will be entitled to a full refund. Refunds will be processed within 10 business days using the original payment method.",
      },
      {
        heading: "3. Event Postponement",
        body: "If an event is postponed, your ticket will remain valid for the rescheduled date. If you are unable to attend the rescheduled event, you may request a refund within 7 days of the postponement announcement.",
      },
      {
        heading: "4. Venue or Lineup Changes",
        body: "After Dark Socials reserves the right to change the venue or lineup without issuing refunds, provided the event still takes place on the advertised date. Significant changes will be communicated as early as possible.",
      },
      {
        heading: "5. Refused Entry",
        body: "Guests refused entry due to failure to present valid ID, intoxication, or disruptive behaviour are not entitled to a refund.",
      },
      {
        heading: "6. How to Request a Refund",
        body: "To request a refund for eligible circumstances, contact us at afterdarksocials@gmail.com with your booking reference and reason for the request. Refund requests must be submitted within the specified timeframes outlined above.",
      },
    ],
  },
  age: {
    title: "Age Requirements",
    sections: [
      {
        heading: "Strictly 18+",
        body: "All After Dark Socials events are strictly for persons aged 18 years and above. This policy is enforced without exception at all events and venues.",
      },
      {
        heading: "Valid Identification",
        body: "All guests must present a valid, government-issued photo identification document upon entry. Accepted forms of ID include: National Identity Card (NIC), Passport, and Driver's Licence. Digital copies or photocopies of ID will not be accepted.",
      },
      {
        heading: "Refusal of Entry",
        body: "Any guest who cannot provide valid photo identification proving they are 18 years of age or older will be refused entry. No refund will be issued in this circumstance.",
      },
      {
        heading: "Alcohol",
        body: "Alcohol is served at our events and venues in accordance with Mauritius liquor licensing laws. After Dark Socials promotes responsible drinking. We reserve the right to refuse service of alcohol to any guest who appears intoxicated.",
      },
      {
        heading: "Venue Policy",
        body: "All events are subject to the age and entry policies of the host venue in addition to After Dark Socials' own requirements. The stricter policy will always apply.",
      },
      {
        heading: "Questions",
        body: "For any questions regarding our age requirements, please contact us at afterdarksocials@gmail.com before purchasing tickets.",
      },
    ],
  },
};

const slugMap: Record<string, string> = {
  "/terms": "terms",
  "/privacy": "privacy",
  "/refund": "refund",
  "/age-requirements": "age",
};

export default function LegalPage() {
  const [location] = useLocation();
  const slug = slugMap[location] || "terms";
  const content = legalContent[slug];
  usePageTitle(content.title);

  return (
    <div className="min-h-screen bg-black text-white">
      {/* Top bar */}
      <div className="border-b border-white/10">
        <div className="max-w-4xl mx-auto px-6 lg:px-12 py-6 flex items-center justify-between">
          <a
            href="/"
            className="inline-flex items-center gap-3 text-white/70 hover:text-white text-xs uppercase tracking-[0.2em] transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            Back
          </a>
          <span className="text-[#c72d28] text-xs uppercase tracking-[0.3em]">
            After Dark Socials
          </span>
        </div>
      </div>

      <div className="max-w-4xl mx-auto px-6 lg:px-12 py-20">
        {/* Header */}
        <div className="mb-16 border-b border-white/10 pb-16">
          <p className="text-[#c72d28] text-xs uppercase tracking-[0.3em] mb-6">Legal</p>
          <h1
            className="text-6xl sm:text-8xl font-black text-white leading-none"
            style={{ fontFamily: "'Bebas Neue', Impact, sans-serif" }}
          >
            {content.title}
          </h1>
          <p className="text-white/65 text-sm mt-6">
            Last updated: December 2026 · After Dark Socials, Mauritius
          </p>
        </div>

        {/* Sections */}
        <div className="space-y-12">
          {content.sections.map((section) => (
            <div key={section.heading} className="grid grid-cols-1 md:grid-cols-4 gap-6 md:gap-12">
              <div>
                <h2 className="text-white/70 text-xs uppercase tracking-[0.2em] leading-relaxed">
                  {section.heading}
                </h2>
              </div>
              <div className="md:col-span-3">
                <p className="text-white/80 text-sm leading-relaxed">{section.body}</p>
              </div>
            </div>
          ))}
        </div>

        {/* Footer note */}
        <div className="mt-20 pt-12 border-t border-white/10">
          <p className="text-white/60 text-xs uppercase tracking-[0.2em]">
            © 2026 After Dark Socials. All rights reserved. · afterdarksocials@gmail.com
          </p>
        </div>
      </div>
    </div>
  );
}