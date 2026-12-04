import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  Post,
  Req,
  UnauthorizedException,
} from "@nestjs/common";
import type { Request } from "express";
import { z } from "zod";
import { ADMIN_ACTIONS, Action, LinkPending } from "@wg/shared";
import { signedInUser } from "../auth/auth.service.ts";
import { TableGateway } from "../table/table.gateway.ts";
import {
  adminAction,
  linkPending,
  listCampaigns,
  listEvents,
  listPending,
  listUsers,
  removeSeats,
} from "./admin.service.ts";

const Id = z.uuid();
const UserId = z.string().min(1).max(100);

// The admin page's reads and housekeeping (docs/backend.md, "Admin"). Every route is for an admin only; the
// rate limit is main.ts's, shared with the library.
@Controller("admin")
export class AdminController {
  constructor(@Inject(TableGateway) private readonly table: TableGateway) {}

  private async admin(req: Request) {
    const user = await signedInUser({ authorization: req.headers.authorization, cookie: req.headers.cookie });
    if (!user) throw new UnauthorizedException();
    if (!user.admin) throw new ForbiddenException("Admins only");
    return user;
  }

  @Get("users")
  async users(@Req() req: Request) {
    await this.admin(req);
    return listUsers();
  }

  // Takes the user out of every game (admin.service, removeSeats).
  @Delete("users/:id/seats")
  @HttpCode(200)
  async removeSeats(@Param("id") id: string, @Req() req: Request) {
    const admin = await this.admin(req);
    const userId = UserId.safeParse(id);
    if (!userId.success) throw new BadRequestException("Not a user id");
    if (userId.data === admin.userId) throw new BadRequestException("You can't remove yourself");
    return removeSeats(this.table, { adminId: admin.userId, userId: userId.data });
  }

  // InconsisID accounts that signed in without an invite (issue #361).
  @Get("pending")
  async pending(@Req() req: Request) {
    await this.admin(req);
    return listPending();
  }

  // Lets one in: linked to an old user, or as a new one.
  @Post("pending/link")
  @HttpCode(200)
  async link(@Req() req: Request, @Body() body: unknown) {
    const admin = await this.admin(req);
    const parsed = LinkPending.safeParse(body);
    if (!parsed.success) throw new BadRequestException(z.prettifyError(parsed.error));
    return linkPending({ adminId: admin.userId, ...parsed.data });
  }

  @Get("campaigns")
  async campaigns(@Req() req: Request) {
    await this.admin(req);
    return listCampaigns();
  }

  // One housekeeping action at one game, acting as its GM. Refusals come back as the ActionResult, like a socket ack.
  @Post("campaigns/:id/action")
  @HttpCode(200)
  async action(@Param("id") id: string, @Req() req: Request, @Body() body: unknown) {
    const admin = await this.admin(req);
    const campaignId = Id.safeParse(id);
    if (!campaignId.success) throw new BadRequestException("Not a campaign id");
    const parsed = Action.safeParse(body);
    if (!parsed.success) throw new BadRequestException(z.prettifyError(parsed.error));
    if (!ADMIN_ACTIONS.has(parsed.data.type)) throw new BadRequestException("Not an admin action");
    const result = await adminAction(this.table, {
      adminId: admin.userId,
      campaignId: campaignId.data,
      action: parsed.data,
    });
    if (!result) throw new NotFoundException("Game not found");
    return result;
  }

  @Get("events")
  async events(@Req() req: Request) {
    await this.admin(req);
    return listEvents();
  }
}
