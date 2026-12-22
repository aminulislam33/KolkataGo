import type { ReactNode } from 'react';
import { ArrowRight } from 'lucide-react';
import type { AppPage } from '../types/transit';
import { SITE_CONFIG } from '../config/site';

/** Change this whenever the rules, privacy policy or terms change. */
const LAST_UPDATED = '23 December 2026';

interface PageProps {
  onNavigate: (page: AppPage) => void;
}

interface Section {
  title: string;
  body: ReactNode;
}

export function FeaturesPage({ onNavigate }: PageProps) {
  const sections: Section[] = [
    {
      title: 'Plan a trip',
      body: (
        <>
          <List
            items={[
              'Start from your GPS position, a stop, a shop, a street or a pin on the map.',
              'Combine Metro, suburban rail, bus, minibus, shared auto and walking in one trip.',
              'Compare fastest, cheapest, shortest and most comfortable options by time, fare and changes.',
              'Leave now, or choose a time and day.',
              'Say if you have luggage or prefer AC.',
              'Open any step to see its stops and zoom to it on the map.',
              'Save places such as Home and College, and reopen your last five trips.',
            ]}
          />
          <PageButton to="planner" label="Open the planner" onNavigate={onNavigate} />
        </>
      ),
    },
    {
      title: 'Suburban trains',
      body: (
        <List
          items={[
            'Train steps use a stored timetable to show the train and its departure time.',
            'See the next few trains for the same journey, for the day you are travelling.',
            'The timetable is not live: delays, cancellations and platform changes are not shown.',
          ]}
        />
      ),
    },
    {
      title: 'Bus and Metro directory',
      body: (
        <>
          <List
            items={[
              'Find a bus by number or name, or by the two stops you want to travel between.',
              'See every stop in order, with the route drawn on a map.',
              'Browse the Metro lines, their stations and where to change.',
            ]}
          />
          <div className="flex flex-wrap gap-x-6">
            <PageButton to="routes" label="Browse bus routes" onNavigate={onNavigate} />
            <PageButton to="metro" label="Browse Metro lines" onNavigate={onNavigate} />
          </div>
        </>
      ),
    },
    {
      title: 'Traffic and disruptions',
      body: (
        <List
          items={[
            'See what other commuters report: congestion, waterlogging, roadblocks, diversions and suspended services.',
            'Routes take active reports into account, and update when new ones arrive.',
            'Preview your trip for normal traffic, office peak, heavy monsoon or late night. This changes only your own view.',
            'Waterlogging reports are compared with current rainfall in Kolkata.',
            'Reports expire on their own after 45 minutes to 3 hours, depending on the problem.',
          ]}
        />
      ),
    },
    {
      title: 'Community updates',
      body: (
        <>
          <List
            items={[
              'Add a missing bus or auto route or stop, or correct an existing route.',
              'Enter what you know. The app looks up missing details for you to check before you submit.',
              'Other commuters review it, and a moderator decides whether it goes live.',
            ]}
          />
          <PageButton to="contribute" label="Add or correct a route" onNavigate={onNavigate} />
        </>
      ),
    },
    {
      title: 'On your phone',
      body: (
        <List
          items={[
            'Install the website like an app from browsers that support it.',
            'No account or sign-up is needed.',
            'Planning a trip needs an internet connection.',
          ]}
        />
      ),
    },
    {
      title: 'What it does not do',
      body: (
        <List
          items={[
            'It does not track buses, autos or trains live.',
            'It does not sell tickets or reserve seats.',
            'Times and fares are estimates. The real ones can differ.',
          ]}
        />
      ),
    },
  ];
  return (
    <DocumentPage
      eyebrow="Features"
      title={`What you can do with ${SITE_CONFIG.appName}`}
      intro="Everything the app offers, and what it can’t do."
      sections={sections}
    />
  );
}

export function RulesPage({ onNavigate }: PageProps) {
  const sections: Section[] = [
    {
      title: 'Reporting a problem',
      body: (
        <List
          items={[
            'Report only what you have seen yourself, and only while it is happening.',
            'Choose the closest location and problem type you can.',
            'If the problem is already listed, confirm it instead of adding another report.',
            'Mark a report as clear only when you know the problem is over.',
            'Do not use your phone to report while driving or riding.',
          ]}
        />
      ),
    },
    {
      title: 'Adding or correcting a route',
      body: (
        <List
          items={[
            'Submit real routes and stops that you know or have checked.',
            'Put the stops in the right order, and check the map before you submit.',
            'Do not copy from Google Maps, other apps or any source that does not allow reuse.',
            'Only bus and auto updates are accepted. For a Metro or rail mistake, contact us.',
          ]}
        />
      ),
    },
    {
      title: 'Reviewing and voting',
      body: (
        <List
          items={[
            'Vote only on routes you know.',
            'You get one vote per item, and cannot vote on your own submission. Votes are counted per internet connection, so people sharing one may share a vote.',
            'Votes help the moderator decide. They do not publish a route by themselves.',
          ]}
        />
      ),
    },
    {
      title: 'Not allowed',
      body: (
        <List
          items={[
            'False reports, or reports meant to divert people or harm an operator or business.',
            'Names, phone numbers, vehicle photos or other personal details about anyone.',
            'Abuse, threats, hate, sexual content, advertising or illegal content.',
            'Bots, scraping that slows the service, or attempts to get around limits or security.',
          ]}
        />
      ),
    },
    {
      title: 'Limits',
      body: (
        <List
          items={[
            'Up to 5 reports and 5 route submissions every 15 minutes from one internet connection.',
            'A report affects at most one nearby route, or the roads right around it if no route is chosen.',
            'A route is treated as closed only after three people report or confirm it.',
          ]}
        />
      ),
    },
    {
      title: 'What happens if rules are broken',
      body: (
        <p>
          We may reject or remove submissions and block access that harms the service. If you think
          something was removed by mistake, or want to report content that breaks these rules,{' '}
          <MailLink subject="Community rules" /> and tell us which item it is.
        </p>
      ),
    },
    {
      title: 'Emergencies',
      body: (
        <p>
          Reports here are not seen by the police, ambulance or fire services. In an emergency, call{' '}
          <a href="tel:112" className={LINK}>
            112
          </a>
          .
        </p>
      ),
    },
  ];
  return (
    <DocumentPage
      eyebrow="Community Rules"
      title="Keep the map useful for everyone"
      intro="Commuters make real decisions from what you post. These rules apply to reports, route submissions and votes."
      sections={sections}
      dated
      related={[
        { to: 'terms', label: 'Terms of Use' },
        { to: 'privacy', label: 'Privacy Policy' },
      ]}
      onNavigate={onNavigate}
    />
  );
}

export function PrivacyPage({ onNavigate }: PageProps) {
  const sections: Section[] = [
    {
      title: 'In short',
      body: (
        <List
          items={[
            'There are no accounts, no ads and no advertising trackers, and we do not sell your data.',
            'Your location is used only if you allow it.',
            'Reports and route submissions are public, so leave personal details out of them.',
          ]}
        />
      ),
    },
    {
      title: 'Location',
      body: (
        <List
          items={[
            'When you plan a trip, your start and destination are sent to our server to find routes. We do not save them in our database.',
            'To draw walking paths, the server asks OpenStreetMap routing services. Your start and destination are first rounded to about 100 metres.',
            'When you open the report form, the app asks for your position if location is allowed. Sending the report includes it, to check whether you are near the problem. We keep only the yes or no result.',
            'The location of the problem itself is saved and shown publicly. If you choose “GPS” for it, that is your exact position.',
            'You can refuse location access, or turn it off in your browser or phone settings, and type places instead.',
          ]}
        />
      ),
    },
    {
      title: 'What our server stores',
      body: (
        <List
          items={[
            'Reports: location, problem type, comment, votes and times.',
            'Route submissions: route details, stops, notes, source links and votes.',
            'Your internet (IP) address with each report, submission and vote, and briefly when you use the route lookup. It is used to limit spam and count one vote each, and is not shown publicly.',
            'A total visit count, without who visited.',
          ]}
        />
      ),
    },
    {
      title: 'Where it is stored',
      body: (
        <List
          items={[
            'The website is hosted by Vercel, and our server runs on Render.',
            'The server keeps the working database. A private copy is saved in Cloudflare R2 object storage in the Asia-Pacific region, and is used to restore the data when the server restarts.',
            'Both hold the reports, submissions, votes and IP addresses listed above.',
          ]}
        />
      ),
    },
    {
      title: 'Where our route data comes from',
      body: (
        <>
          <p>
            Bus stops, bus routes and auto routes were collected from the web using Google’s AI Mode
            and Gemini. Suburban train timings came from India Rail Info. This is information about public transport, not about you. We do not send
            your trips, location, reports or submissions to these AI tools.
          </p>
          <PageButton to="data" label="See all data sources" onNavigate={onNavigate} />
        </>
      ),
    },
    {
      title: 'If you support the project',
      body: (
        <List
          items={[
            'Payments on the “Buy me a coffee” page are optional and happen in your own UPI app. This website does not receive your PIN, bank details or payment status.',
            'As with any UPI payment, the developer’s bank and payment app can show your name, UPI ID, the amount and any note you add.',
            'We do not add this to the app’s database or publish it.',
          ]}
        />
      ),
    },
    {
      title: 'What stays on your device',
      body: (
        <List
          items={[
            'Saved places and your last five trips, so they are ready next time. They are not uploaded to us as a list.',
            'A marker that you have been counted as a visit, and copies of app files so it opens faster.',
            'Clear the site data in your browser, or the app data on Android, to delete them. Your phone’s own backup may include Android app data.',
          ]}
        />
      ),
    },
    {
      title: 'Other services involved',
      body: (
        <>
          <p>
            These companies and projects receive the data needed to do their part, under their own
            privacy policies. Those your browser contacts directly also see your IP address. Some are
            outside India.
          </p>
          <List
            items={[
              'Contacted by your browser: Vercel (website), Render (our server), OpenStreetMap or CARTO (map images), Komoot Photon (place names you search for) and Google Fonts (lettering).',
              'Contacted by our server: OpenStreetMap routing services (rounded walking points), Nominatim and Wikipedia (route and stop names you look up when contributing) and Open-Meteo (city weather, nothing about you).',
              'Used for storage: Cloudflare R2 (private copy of our database).',
            ]}
          />
        </>
      ),
    },
    {
      title: 'How long we keep it',
      body: (
        <List
          items={[
            'Reports and their votes: about 7 days after the report expires.',
            'Rejected route submissions: about 90 days after they were sent.',
            'Pending and approved submissions: for as long as they are used, including the IP address they came from.',
            'Old entries are cleared when someone next submits something, so deletion can take a little longer. The backup is updated with each change.',
            'Hosting companies keep their own technical logs for their own periods.',
          ]}
        />
      ),
    },
    {
      title: 'Your choices',
      body: (
        <p>
          To ask what we hold, correct it, have it deleted or make a complaint,{' '}
          <MailLink subject="Privacy request" />. As there are no accounts, please say which report
          or submission you mean and roughly when you sent it, so we can find it.
        </p>
      ),
    },
    {
      title: 'Children',
      body: (
        <p>
          The app is for general use and does not ask for anyone’s age. If you are under 18, ask a
          parent or guardian before you share your location or submit anything.
        </p>
      ),
    },
    {
      title: 'Changes',
      body: <p>If this policy changes, we will update this page and the date at the top.</p>,
    },
  ];
  return (
    <DocumentPage
      eyebrow="Privacy Policy"
      title="What we collect and why"
      intro={`${SITE_CONFIG.appName} is run by ${SITE_CONFIG.developer.name}, an individual developer in West Bengal, India. This policy covers the website and the Android app.`}
      sections={sections}
      dated
      related={[
        { to: 'terms', label: 'Terms of Use' },
        { to: 'rules', label: 'Community Rules' },
      ]}
      onNavigate={onNavigate}
    />
  );
}

export function TermsPage({ onNavigate }: PageProps) {
  const sections: Section[] = [
    {
      title: 'Using the app',
      body: (
        <p>
          {SITE_CONFIG.appName} is free to use for planning your travel. By using it you agree to
          these terms and, when you post anything, to the{' '}
          <PageLink to="rules" label="Community Rules" onNavigate={onNavigate} />. If you do not
          agree, please do not use it.
        </p>
      ),
    },
    {
      title: 'Not an official service',
      body: (
        <p>
          This is an independent project. It is not run by, approved by or linked to Metro Railway
          Kolkata, Indian Railways, WBTC, any bus or auto operator, or any government body. Their
          names are used only to describe their services and belong to their owners.
        </p>
      ),
    },
    {
      title: 'Times, fares and routes are estimates',
      body: (
        <List
          items={[
            'Information can be incomplete, out of date or wrong. Vehicles are not tracked live.',
            'Bus and auto routes and stops were collected from the web with AI tools (Google’s AI Mode and Gemini), which can make mistakes.',
            'Community reports come from the public and may be mistaken.',
            'Check important journeys, last services and fares with the operator, and allow extra time.',
            'Follow signs, staff and police, and use your own judgement about safety, especially when walking at night or through waterlogged roads.',
          ]}
        />
      ),
    },
    {
      title: 'What you submit',
      body: (
        <List
          items={[
            'You keep any rights you have in what you submit.',
            `You allow ${SITE_CONFIG.appName} to store, edit, show and share it, free of charge, as part of the app and its route data.`,
            'You confirm that you are allowed to share it and that it follows the Community Rules.',
            'We may edit, refuse or remove anything.',
          ]}
        />
      ),
    },
    {
      title: 'Map data and credits',
      body: (
        <>
          <p>
            Map data, road shapes and many stop locations come from{' '}
            <Outside href="https://www.openstreetmap.org/copyright">
              OpenStreetMap contributors
            </Outside>{' '}
            and are available under the{' '}
            <Outside href="https://opendatacommons.org/licenses/odbl/">
              Open Database License
            </Outside>
            . That licence, not these terms, decides how you may reuse that data.
          </p>
          <p>
            Walking and road paths use <Outside href="https://project-osrm.org/">OSRM</Outside>.
            Place search uses <Outside href="https://photon.komoot.io/">Photon by Komoot</Outside>.
            Weather data is from <Outside href="https://open-meteo.com/">Open-Meteo</Outside>. Some
            map images are © <Outside href="https://carto.com/attributions">CARTO</Outside>.
          </p>
          <p>
            Suburban train timings were collected from{' '}
            <Outside href="https://indiarailinfo.com">India Rail Info</Outside>, which is not linked
            to this project.
          </p>
        </>
      ),
    },
    {
      title: 'Supporting the project',
      body: (
        <p>
          You can choose to send a small amount through the{' '}
          <PageLink to="support" label="Buy me a coffee" onNavigate={onNavigate} /> page. It is a
          personal gift to the developer, not a purchase or a charity donation, and gives no extra
          features or influence over routes and reviews. If you paid by mistake,{' '}
          <MailLink subject="Payment" />.
        </p>
      ),
    },
    {
      title: 'Our name and design',
      body: (
        <p>
          The {SITE_CONFIG.appName} name, logo, artwork and original text belong to their creator.
          Please ask before you reuse them.
        </p>
      ),
    },
    {
      title: 'Availability',
      body: (
        <p>
          We may change, pause or stop any part of the service, and it may sometimes be slow or
          unavailable.
        </p>
      ),
    },
    {
      title: 'Responsibility',
      body: (
        <p>
          The service is provided as it is, without guarantees. As far as the law allows, we are not
          responsible for missed connections, extra costs or other losses from relying on it.
          Nothing here removes rights that the law does not allow to be removed.
        </p>
      ),
    },
    {
      title: 'Law and changes',
      body: (
        <p>
          These terms are governed by the laws of India. If they change, we will update this page and
          the date at the top. Continuing to use the app after that means you accept the new terms.
        </p>
      ),
    },
    {
      title: 'Questions and complaints',
      body: (
        <p>
          For questions, copyright concerns or complaints about content,{' '}
          <MailLink subject="Terms of Use" />. Include a link or description of the item, and what is
          wrong with it.
        </p>
      ),
    },
  ];
  return (
    <DocumentPage
      eyebrow="Terms of Use"
      title="The terms for using the app"
      intro={`An agreement between you and ${SITE_CONFIG.developer.name}, who runs ${SITE_CONFIG.appName}.`}
      sections={sections}
      dated
      related={[
        { to: 'privacy', label: 'Privacy Policy' },
        { to: 'rules', label: 'Community Rules' },
      ]}
      onNavigate={onNavigate}
    />
  );
}

const LINK = 'font-semibold text-[#004B8D] underline underline-offset-2 hover:text-[#003a6e]';

type DocumentPageProps = {
  eyebrow: string;
  title: string;
  intro: string;
  sections: Section[];
  dated?: boolean;
} & (
  | { related: { to: AppPage; label: string }[]; onNavigate: (page: AppPage) => void }
  | { related?: undefined; onNavigate?: undefined }
);

function DocumentPage(props: DocumentPageProps) {
  const { eyebrow, title, intro, sections, dated } = props;
  // The URL hash selects the page, so the contents list scrolls instead of linking.
  const jumpTo = (index: number) => {
    const heading = document.getElementById(`section-${index}`);
    heading?.scrollIntoView({ behavior: 'smooth' });
    heading?.focus({ preventScroll: true });
  };
  return (
    <main className="max-w-5xl mx-auto px-4 sm:px-6 py-10 sm:py-12">
      <header className="max-w-2xl">
        <span className="text-xs font-bold uppercase tracking-wider text-[#004B8D]">{eyebrow}</span>
        <h1 className="text-3xl font-extrabold tracking-tight text-slate-900 mt-1">{title}</h1>
        <p className="text-sm sm:text-base text-slate-600 mt-2 leading-relaxed">{intro}</p>
        {dated && <p className="text-xs text-slate-500 mt-2">Last updated: {LAST_UPDATED}</p>}
      </header>
      <div className="mt-8 grid lg:grid-cols-[13rem_minmax(0,1fr)] gap-6 lg:gap-10 items-start">
        <nav aria-label="On this page" className="lg:sticky lg:top-24">
          <div className="text-xs font-bold text-slate-500 mb-1">On this page</div>
          <ul className="flex flex-wrap lg:flex-col gap-x-4">
            {sections.map((section, i) => (
              <li key={section.title}>
                <button
                  onClick={() => jumpTo(i)}
                  className="py-1.5 text-left text-sm text-[#004B8D] hover:underline"
                >
                  {section.title}
                </button>
              </li>
            ))}
          </ul>
        </nav>
        <div className="rounded-2xl bg-white border border-slate-200 shadow-card divide-y divide-slate-100">
          {sections.map((section, i) => (
            <section key={section.title} className="p-5 sm:p-6">
              <h2
                id={`section-${i}`}
                tabIndex={-1}
                className="scroll-mt-24 text-lg font-bold text-slate-900 focus:outline-none"
              >
                {section.title}
              </h2>
              <div className="mt-2 space-y-3 text-sm text-slate-700 leading-relaxed">
                {section.body}
              </div>
            </section>
          ))}
          {props.related && (
            <div className="p-5 sm:p-6 text-sm text-slate-600 flex flex-wrap gap-x-5 gap-y-2">
              <span>See also:</span>
              {props.related.map((link) => (
                <PageLink key={link.to} {...link} onNavigate={props.onNavigate} />
              ))}
            </div>
          )}
        </div>
      </div>
    </main>
  );
}

function List({ items }: { items: string[] }) {
  return (
    <ul className="list-disc pl-5 space-y-1.5">
      {items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  );
}

function PageLink({ to, label, onNavigate }: { to: AppPage; label: string } & PageProps) {
  return (
    <a
      href={`#${to}`}
      onClick={(e) => {
        e.preventDefault();
        onNavigate(to);
      }}
      className={LINK}
    >
      {label}
    </a>
  );
}

function PageButton({ to, label, onNavigate }: { to: AppPage; label: string } & PageProps) {
  return (
    <button
      onClick={() => onNavigate(to)}
      className="inline-flex items-center gap-1.5 py-1 text-sm font-bold text-[#004B8D] hover:underline"
    >
      {label}
      <ArrowRight className="w-4 h-4" />
    </button>
  );
}

function MailLink({ subject }: { subject: string }) {
  const { email } = SITE_CONFIG.developer;
  const full = `${SITE_CONFIG.appName}: ${subject}`;
  return (
    <>
      email{' '}
      <a href={`mailto:${email}?subject=${encodeURIComponent(full)}`} className={`${LINK} break-all`}>
        {email}
      </a>
    </>
  );
}

function Outside({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className={LINK}>
      {children}
    </a>
  );
}
