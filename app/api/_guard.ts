// Optional shared access code so a public deployment doesn't spend the owner's API key for strangers.
export function guard(req: Request): Response | null {
  const code = process.env.ACCESS_CODE;
  if (!code) return null;
  if (req.headers.get("x-access-code") === code) return null;
  return Response.json({ error: "Access code required. Enter it in Settings." }, { status: 401 });
}
