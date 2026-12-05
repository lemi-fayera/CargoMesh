import { useEffect, useState } from 'react';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_REGEX = /^[+\d\s().-]{6,30}$/;

function buildInitialValues(provider) {
  return {
    name: provider?.name || '',
    contactPerson: provider?.contactPerson || '',
    phone: provider?.phone || '',
    email: provider?.email || '',
    serviceAreasText: Array.isArray(provider?.serviceAreas) ? provider.serviceAreas.join(', ') : '',
    notes: provider?.notes || '',
  };
}

export function TransportProviderForm({
  mode = 'create',
  initialProvider = null,
  isSubmitting = false,
  serverError = null,
  serverFieldErrors = [],
  onSubmit,
  onCancel,
}) {
  const [values, setValues] = useState(() => buildInitialValues(initialProvider));
  const [validationError, setValidationError] = useState(null);
  const [fieldErrors, setFieldErrors] = useState([]);

  useEffect(() => {
    setValues(buildInitialValues(initialProvider));
    setValidationError(null);
    setFieldErrors([]);
  }, [initialProvider, mode]);

  function handleChange(field, value) {
    setValues((prev) => ({ ...prev, [field]: value }));
  }

  async function handleFormSubmit(event) {
    event.preventDefault();
    setValidationError(null);
    setFieldErrors([]);

    const name = values.name.trim().replace(/\s+/g, ' ');
    const contactPerson = values.contactPerson.trim();
    const phone = values.phone.trim();
    const email = values.email.trim().toLowerCase();
    const notes = values.notes.trim();
    const serviceAreas = values.serviceAreasText
      .split(',')
      .map((item) => item.trim().replace(/\s+/g, ' '))
      .filter(Boolean);

    const errors = [];
    if (name.length < 2 || name.length > 120) {
      errors.push('Provider name must be between 2 and 120 characters.');
    }
    if (contactPerson.length > 0 && (contactPerson.length < 2 || contactPerson.length > 100)) {
      errors.push('Contact person must be between 2 and 100 characters when provided.');
    }
    if (phone.length > 0 && !PHONE_REGEX.test(phone)) {
      errors.push('Phone number must be 6 to 30 valid phone characters.');
    }
    if (email.length > 0 && (email.length > 254 || !EMAIL_REGEX.test(email))) {
      errors.push('Provider email must be a valid email address.');
    }
    if (serviceAreas.length > 25 || serviceAreas.some((area) => area.length > 100)) {
      errors.push('Provide at most 25 service areas, each up to 100 characters.');
    }
    if (notes.length > 1000) {
      errors.push('Notes cannot exceed 1000 characters.');
    }

    if (errors.length > 0) {
      setValidationError('Please fix the following fields:');
      setFieldErrors(errors);
      return;
    }

    await onSubmit({
      name,
      contactPerson,
      phone,
      email,
      serviceAreas,
      notes,
    });
  }

  const displayedError = validationError || serverError;
  const displayedDetails = fieldErrors.length > 0 ? fieldErrors : serverFieldErrors;

  return (
    <section
      aria-labelledby="provider-form-heading"
      className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs"
    >
      <div className="mb-4 flex items-center justify-between gap-4">
        <div>
          <h2 id="provider-form-heading" className="text-base font-semibold text-slate-900">
            {mode === 'edit' ? 'Edit Transport Provider' : 'Add Transport Provider'}
          </h2>
          <p className="text-xs text-slate-500">
            External carrier or fleet operator record scoped to your organization.
          </p>
        </div>

        <button
          type="button"
          onClick={onCancel}
          disabled={isSubmitting}
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
        >
          Cancel
        </button>
      </div>

      {displayedError && (
        <div
          role="alert"
          className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
        >
          <p className="font-medium">{displayedError}</p>
          {displayedDetails.length > 0 && (
            <ul className="mt-1 list-disc space-y-0.5 pl-5 text-xs text-rose-700">
              {displayedDetails.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      <form onSubmit={handleFormSubmit} className="grid gap-4 sm:grid-cols-2" noValidate>
        <div className="sm:col-span-2">
          <label htmlFor="provider-name" className="block text-sm font-medium text-slate-700">
            Provider name
          </label>
          <input
            id="provider-name"
            name="name"
            type="text"
            required
            value={values.name}
            onChange={(event) => handleChange('name', event.target.value)}
            className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
            placeholder="Awash Express Transport PLC"
          />
        </div>

        <div>
          <label
            htmlFor="provider-contact-person"
            className="block text-sm font-medium text-slate-700"
          >
            Contact person
          </label>
          <input
            id="provider-contact-person"
            name="contactPerson"
            type="text"
            value={values.contactPerson}
            onChange={(event) => handleChange('contactPerson', event.target.value)}
            className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
            placeholder="Kebede Lemma"
          />
        </div>

        <div>
          <label htmlFor="provider-phone" className="block text-sm font-medium text-slate-700">
            Phone
          </label>
          <input
            id="provider-phone"
            name="phone"
            type="tel"
            value={values.phone}
            onChange={(event) => handleChange('phone', event.target.value)}
            className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
            placeholder="+251 911 223344"
          />
        </div>

        <div>
          <label htmlFor="provider-email" className="block text-sm font-medium text-slate-700">
            Email
          </label>
          <input
            id="provider-email"
            name="email"
            type="email"
            value={values.email}
            onChange={(event) => handleChange('email', event.target.value)}
            className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
            placeholder="dispatch@provider.example"
          />
        </div>

        <div>
          <label
            htmlFor="provider-service-areas"
            className="block text-sm font-medium text-slate-700"
          >
            Service areas
          </label>
          <input
            id="provider-service-areas"
            name="serviceAreas"
            type="text"
            value={values.serviceAreasText}
            onChange={(event) => handleChange('serviceAreasText', event.target.value)}
            className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
            placeholder="Addis Ababa, Adama, Modjo"
          />
          <p className="mt-1 text-xs text-slate-500">Comma-separated corridors or cities.</p>
        </div>

        <div className="sm:col-span-2">
          <label htmlFor="provider-notes" className="block text-sm font-medium text-slate-700">
            Notes
          </label>
          <textarea
            id="provider-notes"
            name="notes"
            rows={3}
            value={values.notes}
            onChange={(event) => handleChange('notes', event.target.value)}
            className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
            placeholder="Equipment types, corridor reliability notes, or operating hours."
          />
        </div>

        <div className="flex justify-end gap-2 sm:col-span-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={isSubmitting}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={isSubmitting}
            className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isSubmitting
              ? mode === 'edit'
                ? 'Saving changes...'
                : 'Creating provider...'
              : mode === 'edit'
                ? 'Save changes'
                : 'Create provider'}
          </button>
        </div>
      </form>
    </section>
  );
}
