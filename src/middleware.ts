import { NextResponse, type NextRequest } from "next/server";

/**
 * Solo pasa la ruta a los server components (`x-pathname`): el layout de la
 * app la necesita para dejar en «Mi plan» a una organización sin plan.
 * No toca la BD ni la sesión.
 */
export function middleware(req: NextRequest) {
  const headers = new Headers(req.headers);
  headers.set("x-pathname", req.nextUrl.pathname);
  return NextResponse.next({ request: { headers } });
}

export const config = {
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico|.*[.].*).*)"],
};
