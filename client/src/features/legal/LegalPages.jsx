import { Link } from 'react-router-dom';

const SCHOOL = "St. Peter's Boys Mumias";

function LegalLayout({ title, updated, children }) {
  return (
    <main className="min-h-screen bg-stone-50 px-4 py-10">
      <article className="mx-auto max-w-3xl rounded-2xl border border-stone-200 bg-white p-6 sm:p-8">
        <div className="mb-6 flex items-center gap-3">
          <img src="/logo-small.webp" alt={`${SCHOOL} crest`} width="48" height="48" className="h-12 w-12 object-contain" />
          <div>
            <h1 className="text-lg font-bold text-stone-900">{title}</h1>
            <p className="text-xs text-stone-500">{SCHOOL} — Remedial Management Portal · Last updated {updated}</p>
          </div>
        </div>
        <div className="space-y-5 text-sm leading-relaxed text-stone-700">{children}</div>
        <p className="mt-8 border-t border-stone-100 pt-4 text-xs">
          <Link to="/portal-select" className="font-medium text-brand-dark hover:underline">Back to the portal sign-in</Link>
        </p>
      </article>
    </main>
  );
}

function Section({ heading, children }) {
  return (
    <section>
      <h2 className="mb-1.5 text-sm font-semibold text-stone-900">{heading}</h2>
      {children}
    </section>
  );
}

export function PrivacyPolicyPage() {
  return (
    <LegalLayout title="Privacy Policy" updated="13 December 2026">
      <Section heading="What this portal is">
        <p>
          This portal is the internal remedial management system for {SCHOOL}. It is used by authorised
          staff and by parents/guardians of enrolled learners to manage remedial lessons, attendance,
          and remedial fee payments. It is not a public website.
        </p>
      </Section>
      <Section heading="Information we store">
        <ul className="list-disc space-y-1 pl-5">
          <li>Staff and parent account details: name, email, phone number, and staff number where applicable.</li>
          <li>Learner records: admission number, class/stream enrolment, and parent links.</li>
          <li>Remedial operations: timetables, lesson attendance and status records, remedial fee structures, payments, and claims.</li>
          <li>Sign-in security data: securely hashed passwords and rotating refresh-token cookies.</li>
        </ul>
      </Section>
      <Section heading="How information is used">
        <p>
          Information is used only to run remedial programmes: scheduling lessons, recording attendance,
          collecting and reconciling remedial fees, resolving payment claims, and communicating relevant
          records to staff and parents. Access is role-based — for example, teachers see their assigned
          classes and subjects, and parents see only their own children’s records.
        </p>
      </Section>
      <Section heading="Cookies and local storage">
        <p>
          We use only essential cookies (a secure refresh-token cookie for staying signed in) and browser
          storage for your access token and session choices. We do not use advertising or tracking cookies,
          so no cookie-consent banner is required.
        </p>
      </Section>
      <Section heading="Sharing and retention">
        <p>
          Records are not sold or shared with third parties for marketing. They are retained as part of the
          school’s academic and financial records. To request correction or removal of your personal details,
          contact the school office, which administers this portal.
        </p>
      </Section>
      <Section heading="Security">
        <p>
          Passwords are hashed, connections should be served over HTTPS in production, and sign-in attempts
          are rate-limited. Staff and parents must keep their credentials private and change temporary
          passwords at first sign-in.
        </p>
      </Section>
    </LegalLayout>
  );
}

export function TermsOfServicePage() {
  return (
    <LegalLayout title="Terms of Service" updated="13 December 2026">
      <Section heading="Acceptance">
        <p>
          By signing in to the {SCHOOL} Remedial Management Portal you agree to these terms. The portal is
          provided for authorised staff, parents, and guardians of enrolled learners.
        </p>
      </Section>
      <Section heading="Accounts">
        <ul className="list-disc space-y-1 pl-5">
          <li>Accounts are issued by the school. You must sign in with your own credentials and change any temporary password immediately.</li>
          <li>You are responsible for activity under your account. Report suspected misuse to the school office promptly.</li>
          <li>The school may suspend or remove accounts that misuse the portal or no longer have a legitimate relationship with the school.</li>
        </ul>
      </Section>
      <Section heading="Records and payments">
        <p>
          Lesson, attendance, and payment records shown in the portal are the school’s official records for
          remedial programmes. If a record looks incorrect, contact the school or your child’s class teacher
          rather than altering records you are not authorised to change. Payments recorded here must match
          amounts actually received by the school.
        </p>
      </Section>
      <Section heading="Acceptable use">
        <ul className="list-disc space-y-1 pl-5">
          <li>Use the portal only for legitimate school purposes.</li>
          <li>Do not attempt to access another user’s records, bypass role restrictions, or disrupt the service.</li>
          <li>Do not share learner or payment information outside the school community except as permitted by the school.</li>
        </ul>
      </Section>
      <Section heading="Availability and liability">
        <p>
          The school aims to keep the portal available during term time but does not guarantee uninterrupted
          service. Schedules, fees, and records may be corrected by authorised staff when errors are identified.
          Nothing in these terms limits rights that cannot lawfully be limited.
        </p>
      </Section>
      <Section heading="Changes">
        <p>
          These terms may be updated by the school as operations change. The version on this page is the
          current version.
        </p>
      </Section>
    </LegalLayout>
  );
}
