import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE } from "@/lib/google-auth/session";

/** Ends the app session. POST only so it can't be triggered by a cross-site link. */
export async function POST(request: NextRequest) {
  const response = NextResponse.redirect(
    new URL("/login?signed_out=1", request.nextUrl.origin),
    303,
  );
  response.cookies.set(SESSION_COOKIE, "", { path: "/", maxAge: 0 });
  return response;
}
