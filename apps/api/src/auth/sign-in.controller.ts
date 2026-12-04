import {
  Body,
  Controller,
  Get,
  Inject,
  Logger,
  NotFoundException,
  Post,
  Req,
  Res,
  UnauthorizedException,
} from "@nestjs/common";
import type { CookieOptions, Request, Response } from "express";
import { z } from "zod";
import { OIDC_TX_COOKIE, SESSION_COOKIE } from "@wg/auth/api";
import { TableGateway } from "../table/table.gateway.ts";
import { readCookie, signedInUser, COOKIE as GUEST_COOKIE } from "./auth.service.ts";
import { SESSION_MAX_MS } from "./session.schema.ts";
import { idpAccountUrl, loadSignInConfig, safeReturnTo } from "./sign-in.rules.ts";
import { endSessionByToken, signInFlows } from "./sign-in.service.ts";

// Read once at boot (main.ts imports this through AppModule): a bad config refuses to boot; no config means sign-in
// is off and every route below but /logout answers 404.
const SIGN_IN = loadSignInConfig(process.env);
const signIn = SIGN_IN && signInFlows(SIGN_IN);

// `__Host-` cookies. Secure even on http://localhost, which browsers treat as a secure context.
const COOKIE: CookieOptions = { httpOnly: true, secure: true, sameSite: "lax", path: "/" };
const TX_MAX_AGE_MS = 600_000;

const LoginBody = z.object({ returnTo: z.string().max(300).optional() }).catch({});
const LogoutBody = z.object({ logout_token: z.string().min(1).max(8000) });

// The lobby reads `signin` and says what happened; the reason itself goes to the log only.
const landOn = (res: Response, signin: "failed" | "pending") => res.redirect(303, `/?signin=${signin}`);

// Sign in, sign out and the back-channel logout through InconsisID (issue #361). Plain REST outside the action path,
// like the character library: a session belongs to no campaign.
@Controller("auth")
export class SignInController {
  private readonly log = new Logger(SignInController.name);
  constructor(@Inject(TableGateway) private readonly table: TableGateway) {}

  // Who is signed in on this browser: the lobby and /admin ask before reading anything else.
  @Get("me")
  async me(@Req() req: Request) {
    const user = await signedInUser(req.headers);
    if (!user) throw new UnauthorizedException();
    return user;
  }

  // MANAGE ACCOUNT: the provider's own account pages (passkeys, name, recovery codes), which send the user back here.
  @Get("account")
  account(@Res() res: Response) {
    if (!signIn) throw new NotFoundException();
    res.redirect(303, idpAccountUrl(signIn.config));
  }

  // A form POST from the web, never a link, so a foreign page can't start a sign-in. Its cookies are set for the
  // callback's origin, so it must come from there: a LAN address over http would lose them.
  @Post("login")
  async login(@Req() req: Request, @Body() body: unknown, @Res() res: Response) {
    if (!signIn) throw new NotFoundException();
    if (req.headers.origin !== signIn.config.webOrigin) return landOn(res, "failed");
    const { handle, url } = await signIn.start({ returnTo: safeReturnTo(LoginBody.parse(body).returnTo) });
    res.cookie(OIDC_TX_COOKIE, handle, { ...COOKIE, maxAge: TX_MAX_AGE_MS });
    res.redirect(303, url.href);
  }

  // The provider's redirect back. An account the table doesn't know yet, outside an invite, waits for /admin.
  @Get("callback")
  async callback(@Req() req: Request, @Res() res: Response) {
    if (!signIn) throw new NotFoundException();
    const cookie = req.headers.cookie;
    res.clearCookie(OIDC_TX_COOKIE, COOKIE);
    const result = await signIn.finish({
      handle: readCookie(cookie, OIDC_TX_COOKIE),
      callbackUrl: req.originalUrl,
      previousSession: readCookie(cookie, SESSION_COOKIE),
    });
    if (!result.ok) {
      if ("pending" in result) {
        this.log.log("sign-in pending: an account without an invite or a link");
        return landOn(res, "pending");
      }
      this.log.warn(`sign-in refused: ${result.reason}`);
      return landOn(res, "failed");
    }
    await this.table.endSessions(result.ended);
    this.log.log(`signed in: user ${result.userId}`);
    res.cookie(SESSION_COOKIE, result.token, { ...COOKIE, maxAge: SESSION_MAX_MS });
    res.redirect(303, result.returnTo);
  }

  // Ends the api session and its sockets, then hands over to the provider, which asks before ending its own.
  @Post("logout")
  async logout(@Req() req: Request, @Res() res: Response) {
    const token = readCookie(req.headers.cookie, SESSION_COOKIE);
    const { ended, redirect } = signIn
      ? await signIn.logout(token)
      : { ended: await endSessionByToken(token), redirect: "/" };
    await this.table.endSessions(ended);
    res.clearCookie(SESSION_COOKIE, COOKIE);
    // A guest seat left on this device would bounce the lobby back into that table (app/leave).
    res.clearCookie(GUEST_COOKIE, { path: "/" });
    res.redirect(303, redirect);
  }

  // The provider, server to server: reads no cookie, answers 200 or 400 and is never cached.
  @Post("backchannel-logout")
  async backchannelLogout(@Body() body: unknown, @Res() res: Response) {
    if (!signIn) throw new NotFoundException();
    res.set("Cache-Control", "no-store");
    const parsed = LogoutBody.safeParse(body);
    const result = parsed.success ? await signIn.receiveLogout(parsed.data.logout_token) : null;
    if (!result?.ok) {
      this.log.warn(`back-channel logout refused: ${result?.reason ?? "no logout_token"}`);
      return res.sendStatus(400);
    }
    await this.table.endSessions(result.ended);
    this.log.log(`back-channel logout: ${result.ended.length} session(s) ended`);
    res.sendStatus(200);
  }
}
