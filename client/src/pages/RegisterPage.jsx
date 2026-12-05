import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Layout } from '../components/Layout.jsx';
import { useAuth } from '../context/AuthContext.jsx';

export function RegisterPage() {
  const { register } = useAuth();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [organizationName, setOrganizationName] = useState('');
  const [formError, setFormError] = useState(null);
  const [fieldErrors, setFieldErrors] = useState([]);
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(event) {
    event.preventDefault();
    setFormError(null);
    setFieldErrors([]);

    const trimmedName = fullName.trim();
    const trimmedEmail = email.trim();
    const trimmedOrg = organizationName.trim();
    const clientErrors = [];

    if (trimmedName.length < 2 || trimmedName.length > 100) {
      clientErrors.push('Full name must be between 2 and 100 characters.');
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      clientErrors.push('Please enter a valid email address.');
    }
    if (password.length < 12 || password.length > 128) {
      clientErrors.push('Password must be between 12 and 128 characters.');
    }
    if (trimmedOrg.length < 2 || trimmedOrg.length > 120) {
      clientErrors.push('Organization name must be between 2 and 120 characters.');
    }

    if (clientErrors.length > 0) {
      setFormError('Please review the highlighted requirements:');
      setFieldErrors(clientErrors);
      return;
    }

    setIsSubmitting(true);
    try {
      await register({
        fullName: trimmedName,
        email: trimmedEmail,
        password,
        organizationName: trimmedOrg,
      });
    } catch (error) {
      setFormError(error?.message || 'Registration failed. Please try again.');
      if (Array.isArray(error?.details)) {
        setFieldErrors(error.details.map((item) => item.message));
      }
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Layout>
      <div className="mx-auto max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
        <h1 className="text-xl font-semibold tracking-tight text-slate-900">
          Create your CargoMesh account
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Register your user profile and initial business organization.
        </p>

        {formError && (
          <div
            role="alert"
            className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
          >
            <p className="font-medium">{formError}</p>
            {fieldErrors.length > 0 && (
              <ul className="mt-1 list-disc space-y-0.5 pl-5 text-xs text-rose-700">
                {fieldErrors.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            )}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4" noValidate>
          <div>
            <label htmlFor="register-full-name" className="block text-sm font-medium text-slate-700">
              Full name
            </label>
            <input
              id="register-full-name"
              name="fullName"
              type="text"
              autoComplete="name"
              required
              value={fullName}
              onChange={(event) => setFullName(event.target.value)}
              className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
              placeholder="Abebe Bikila"
            />
          </div>

          <div>
            <label htmlFor="register-email" className="block text-sm font-medium text-slate-700">
              Work email
            </label>
            <input
              id="register-email"
              name="email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
              placeholder="operations@company.com"
            />
          </div>

          <div>
            <label
              htmlFor="register-organization-name"
              className="block text-sm font-medium text-slate-700"
            >
              Organization name
            </label>
            <input
              id="register-organization-name"
              name="organizationName"
              type="text"
              autoComplete="organization"
              required
              value={organizationName}
              onChange={(event) => setOrganizationName(event.target.value)}
              className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
              placeholder="Addis Freight PLC"
            />
          </div>

          <div>
            <label htmlFor="register-password" className="block text-sm font-medium text-slate-700">
              Password
            </label>
            <input
              id="register-password"
              name="password"
              type="password"
              autoComplete="new-password"
              required
              minLength={12}
              maxLength={128}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-900 focus:outline-none"
            />
            <p className="mt-1 text-xs text-slate-500">
              Use 12 to 128 characters. Passphrases are welcome.
            </p>
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isSubmitting ? 'Creating account...' : 'Create account'}
          </button>
        </form>

        <p className="mt-5 text-center text-sm text-slate-600">
          Already have an account?{' '}
          <Link to="/login" className="font-medium text-slate-900 underline underline-offset-2">
            Sign in
          </Link>
        </p>
      </div>
    </Layout>
  );
}
