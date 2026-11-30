import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import toast from "react-hot-toast";
import { AnimatePresence, motion } from "framer-motion";
import { Check, CircleAlert } from "lucide-react";
import api, { getErrorMessage } from "../../lib/api.js";
import Button from "../../components/ui/Button.jsx";
import Blobs from "../../components/motion/Blobs.jsx";
import Reveal from "../../components/motion/Reveal.jsx";
import SplitWords from "../../components/motion/SplitWords.jsx";
import { Field, inputClass } from "../../components/ui/Field.jsx";
import useTitle from "../../hooks/useTitle.js";
import { SITE } from "../../config/site.js";
import { container, ease } from "../../lib/status.js";
import { todayUTC, weekdayOf } from "../../lib/format.js";
import { PRICING_PLANS } from "../../config/pricing.js";

const empty = { name: "", email: "", message: "", preferredDate: "", website: "" };
const next = [
  "We read your brief and any footage or references you share.",
  "We email you to confirm a time that works for both of us.",
  "We talk it through, agree the scope and send a clear quote.",
];

export default function Contact() {
  useTitle("Book a call");
  // "Get started" on a pricing card links here with ?plan=...&pack=..., so we pre-fill the message
  const [params] = useSearchParams();
  const chosen = PRICING_PLANS.find((p) => p.id === params.get("plan"));
  const packSize = params.get("pack");
  const prefill = chosen ? `I'm interested in the ${chosen.name} plan${packSize ? ` (${packSize}-video pack)` : ""}. ` : "";
  const [form, setForm] = useState({ ...empty, message: prefill });
  const [errors, setErrors] = useState({});
  const [sending, setSending] = useState(false);
  const [sentTo, setSentTo] = useState(null);
  const [serverError, setServerError] = useState("");

  const set = (key) => (e) => {
    setForm((f) => ({ ...f, [key]: e.target.value }));
    setErrors((er) => ({ ...er, [key]: undefined }));
  };

  const validate = () => {
    const er = {};
    if (!form.name.trim()) er.name = "Enter your name.";
    if (!/^\S+@\S+\.\S+$/.test(form.email.trim())) er.email = "Enter a valid email address.";
    if (form.message.trim().length < 10) er.message = "Tell us a little more, at least 10 characters.";
    if (!form.preferredDate) er.preferredDate = "Choose the day you'd like to talk.";
    else if (form.preferredDate < todayUTC()) er.preferredDate = "Choose today or a later date.";
    setErrors(er);
    return Object.keys(er).length === 0;
  };

  const submit = async (e) => {
    e.preventDefault();
    setServerError("");
    if (!validate()) return;
    setSending(true);
    try {
      await api.post("/enquiries", {
        ...form,
        name: form.name.trim(),
        email: form.email.trim(),
        // from a pricing card's "Get started" link (?plan=...&pack=...); the backend stores them with the enquiry
        ...(chosen ? { plan: chosen.id, pack: Number(packSize) || undefined } : {}),
      });
      setSentTo({ name: form.name.trim().split(" ")[0], email: form.email.trim() });
      setForm(empty);
    } catch (err) {
      const msg = getErrorMessage(err);
      setServerError(msg);
      toast.error(msg);
    } finally {
      setSending(false);
    }
  };

  const day = weekdayOf(form.preferredDate);

  return (
    <section className="relative isolate overflow-hidden pb-24 pt-36 md:pt-44">
      <Blobs />
      <div className={`${container} relative grid gap-14 lg:grid-cols-[1fr_1.1fr] lg:gap-20`}>
        <div className="lg:pt-6">
          <SplitWords as="h1" immediate delay={0.1} text="Let's make something *worth watching.*" className="text-[clamp(2.75rem,6vw,5rem)]" />
          <Reveal delay={0.4}>
            <p className="mt-6 max-w-md text-lg leading-relaxed text-mute">Tell us about your project and pick a day to talk. We'll reply to confirm a time.</p>
            <h2 className="display mt-14 text-2xl">What happens next</h2>
            <ol className="mt-6 space-y-5">
              {next.map((t, i) => (
                <li key={t} className="flex gap-4">
                  <span className="grid size-8 shrink-0 place-items-center rounded-full bg-ink text-sm font-semibold tabular-nums text-white">{i + 1}</span>
                  <p className="pt-1 leading-relaxed text-ink/75">{t}</p>
                </li>
              ))}
            </ol>
            <p className="mt-12 text-mute">
              Prefer email?{" "}
              <a href={`mailto:${SITE.email}`} className="font-semibold text-chroma hover:underline">{SITE.email}</a>
            </p>
          </Reveal>
        </div>

        <Reveal delay={0.25} y={40}>
          <div className="rounded-[2rem] border border-white bg-white/85 p-6 shadow-card backdrop-blur sm:p-9">
            <AnimatePresence mode="wait" initial={false}>
              {sentTo ? (
                <motion.div key="done" role="status" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.5, ease }} className="py-8 text-center">
                  <span className="mx-auto grid size-16 place-items-center rounded-full bg-chroma text-white">
                    <Check className="size-8" />
                  </span>
                  <h2 className="display mt-6 text-4xl">Thanks, {sentTo.name}.</h2>
                  <p className="mx-auto mt-3 max-w-sm text-lg text-mute">Your enquiry is in. We'll reply to {sentTo.email} within {SITE.responseTime}.</p>
                  <Button variant="outline" className="mt-8" onClick={() => setSentTo(null)}>Send another enquiry</Button>
                </motion.div>
              ) : (
                <motion.form key="form" onSubmit={submit} noValidate className="space-y-5" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                  {/* honeypot: hidden from people, bots fill it in */}
                  <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
                    <label htmlFor="website">Website</label>
                    <input id="website" name="website" tabIndex={-1} autoComplete="off" value={form.website} onChange={set("website")} />
                  </div>

                  <div className="grid gap-5 sm:grid-cols-2">
                    <Field label="Your name" htmlFor="name" error={errors.name}>
                      <input id="name" className={inputClass} value={form.name} onChange={set("name")} autoComplete="name" placeholder="Rahul Sharma" />
                    </Field>
                    <Field label="Email" htmlFor="email" error={errors.email}>
                      <input id="email" type="email" className={inputClass} value={form.email} onChange={set("email")} autoComplete="email" placeholder="you@company.com" />
                    </Field>
                  </div>

                  <Field label="About your project" htmlFor="message" error={errors.message} hint="What are you making, and when do you need it?">
                    <textarea id="message" rows={5} className={`${inputClass} resize-y`} value={form.message} onChange={set("message")} placeholder="We need a 60 second promo shot and edited for our product launch." />
                  </Field>

                  <Field label="Preferred day to talk" htmlFor="preferredDate" error={errors.preferredDate} hint={day ? `That's a ${day}.` : "Pick the date you'd like to talk."}>
                    <input id="preferredDate" type="date" min={todayUTC()} className={inputClass} value={form.preferredDate} onChange={set("preferredDate")} />
                  </Field>

                  {serverError && (
                    <p role="alert" className="flex items-start gap-2 rounded-xl bg-danger/10 px-4 py-3 text-sm font-semibold text-danger">
                      <CircleAlert className="mt-0.5 size-4 shrink-0" /> {serverError}
                    </p>
                  )}

                  <Button type="submit" variant="ink" size="lg" loading={sending} className="w-full">Send enquiry</Button>
                </motion.form>
              )}
            </AnimatePresence>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
