// SIGN IN through InconsisID (issue #361): a form POST, never a link, so a foreign page can't start a sign-in. The api
// sends the browser on to the provider and, once signed in, back to `returnTo` (one of the app's own routes; anything
// else lands on the lobby, sign-in.rules.ts).
type SignInButtonProps = { returnTo?: string; label?: string };

export function SignInButton({ returnTo = "/", label = "SIGN IN" }: SignInButtonProps) {
  return (
    <form method="post" action="/api/auth/login">
      <input type="hidden" name="returnTo" value={returnTo} />
      <button type="submit" className="btn primary">
        {label}
      </button>
    </form>
  );
}
