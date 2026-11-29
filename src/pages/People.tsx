import { FormEvent, useEffect, useState } from "react";
import { Mail, Pencil, Users, X } from "lucide-react";
import { db, Person, PersonDetails } from "../lib/db";
import { formatMoney } from "../lib/reference";
import { shell } from "../lib/backend";
import { Card, CardTitle, EmptyState, PageHeader, buttonGhost, buttonPrimary, field } from "../components/ui";

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** A friendly email asking someone to settle what they owe. */
export const reminderLink = (person: Person) => {
  const amount = formatMoney(person.balance_cents);
  const subject = `Settling up: ${amount}`;
  const body = `Hi ${person.name},\n\nA quick reminder that you owe me ${amount} for our shared expenses.\n\nThanks!`;
  return `mailto:${encodeURIComponent(person.email ?? "")}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
};

export function People() {
  const [people, setPeople] = useState<Person[] | null>(null);
  const [editing, setEditing] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = () => db.getPeople().then(setPeople, (e) => setError(errorText(e)));
  useEffect(() => {
    load();
  }, []);

  const act = async (action: () => Promise<unknown>) => {
    setError(null);
    try {
      await action();
      await load();
      return true;
    } catch (e) {
      setError(errorText(e));
      return false;
    }
  };

  const remind = (p: Person) => shell.openOutside(reminderLink(p)).catch((e) => setError(errorText(e)));

  return (
    <div>
      <PageHeader title="My people" subtitle="The people you split costs with." />

      <Card className="p-6 mb-6">
        <CardTitle>Add a person</CardTitle>
        <PersonForm submitLabel="Add person" onSave={(details) => act(() => db.addPerson(details))} />
        {error && editing === null && <p className="mt-3 text-sm text-red-600 dark:text-red-400">{error}</p>}
      </Card>

      {people && people.length === 0 ? (
        <Card>
          <EmptyState icon={<Users size={36} />} title="No people yet" hint="Add someone above, or import a Splitwise export to bring in its members." />
        </Card>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {(people ?? []).map((p) =>
            editing === p.id ? (
              <Card key={p.id} className="p-5">
                <PersonForm
                  stacked
                  initial={p}
                  submitLabel="Save"
                  onCancel={() => {
                    setEditing(null);
                    setError(null);
                  }}
                  onSave={async (details) => {
                    const ok = await act(() => db.updatePerson(p.id, details));
                    if (ok) setEditing(null);
                    return ok;
                  }}
                />
                {error && <p className="mt-3 text-sm text-red-600 dark:text-red-400">{error}</p>}
              </Card>
            ) : (
              <Card key={p.id} className="relative p-5">
                <div className="absolute right-3 top-3 flex gap-1">
                  <button
                    className="rounded-md p-1 text-faint hover:bg-surface-muted hover:text-ink"
                    aria-label={`Edit ${p.name}`}
                    title="Edit"
                    onClick={() => {
                      setError(null);
                      setEditing(p.id);
                    }}
                  >
                    <Pencil size={15} />
                  </button>
                  <button
                    className="rounded-md p-1 text-faint hover:bg-surface-muted hover:text-ink"
                    aria-label={`Remove ${p.name}`}
                    title="Remove"
                    onClick={() => confirm(`Remove ${p.name}?`) && act(() => db.deletePerson(p.id))}
                  >
                    <X size={16} />
                  </button>
                </div>
                <p className="pr-14 font-semibold text-ink">{p.name}</p>
                {p.email && <p className="mt-0.5 truncate text-sm text-muted">{p.email}</p>}
                {p.note && <p className="mt-1 text-sm text-muted">{p.note}</p>}
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                  <p className={`text-sm font-medium tabular-nums ${
                    p.balance_cents > 0 ? "text-emerald-700 dark:text-emerald-400" : p.balance_cents < 0 ? "text-red-600 dark:text-red-400" : "text-muted"
                  }`}>
                    {p.balance_cents > 0 ? `Owes you ${formatMoney(p.balance_cents)}` : p.balance_cents < 0 ? `You owe ${formatMoney(-p.balance_cents)}` : "Settled up"}
                  </p>
                  {p.balance_cents > 0 && p.email && (
                    <button className={buttonGhost} onClick={() => remind(p)} title={`Email ${p.name} a reminder`}>
                      <Mail size={14} /> Send reminder
                    </button>
                  )}
                </div>
              </Card>
            )
          )}
        </div>
      )}
    </div>
  );
}

function PersonForm({ initial, submitLabel, stacked, onSave, onCancel }: {
  initial?: Person;
  submitLabel: string;
  /** One field per line, for a card. */
  stacked?: boolean;
  onSave: (details: PersonDetails) => Promise<boolean>;
  onCancel?: () => void;
}) {
  const [name, setName] = useState(initial?.name ?? "");
  const [email, setEmail] = useState(initial?.email ?? "");
  const [note, setNote] = useState(initial?.note ?? "");

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const saved = await onSave({ name: name.trim(), email: email.trim() || null, note: note.trim() || null });
    if (saved && !initial) {
      setName("");
      setEmail("");
      setNote("");
    }
  };

  const grow = stacked ? "w-full" : "flex-1 min-w-48";
  return (
    <form onSubmit={submit} noValidate className={stacked ? "space-y-2" : "flex flex-wrap items-end gap-3"}>
      <input className={`${grow} ${field}`} placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} aria-label="Name" autoFocus={stacked} />
      <input className={`${grow} ${field}`} placeholder="Email (optional)" type="email" value={email} onChange={(e) => setEmail(e.target.value)} aria-label="Email" />
      <input className={`${grow} ${field}`} placeholder="Note (optional)" value={note} onChange={(e) => setNote(e.target.value)} aria-label="Note" />
      <div className="flex gap-2">
        <button className={buttonPrimary} disabled={!name.trim()}>{submitLabel}</button>
        {onCancel && <button type="button" className={buttonGhost} onClick={onCancel}>Cancel</button>}
      </div>
    </form>
  );
}
