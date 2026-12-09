import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Put,
  Query,
} from '@nestjs/common';
import {
  journalDateSchema,
  listJournalQuerySchema,
  saveJournalEntrySchema,
  type JournalEntry,
  type JournalEntryList,
} from '@repo/api';

import { CurrentUser, type AuthenticatedUser } from '../common/auth.decorators';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import {
  JournalService,
  type ParsedListJournalQuery,
  type ParsedSaveJournalEntry,
} from './journal.service';

const uuid = new ParseUUIDPipe();
const date = new ZodValidationPipe(journalDateSchema);

/** The signed-in user's own journal in a workspace. Entries are addressed by day (YYYY-MM-DD). */
@Controller('workspaces/:workspaceId/journal')
export class JournalController {
  constructor(private readonly journal: JournalService) {}

  /** Newest first. `?from=&to=` for a date range (the week strip), `?before=` for older pages. */
  @Get()
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Param('workspaceId', uuid) workspaceId: string,
    @Query(new ZodValidationPipe(listJournalQuerySchema))
    query: ParsedListJournalQuery,
  ): Promise<JournalEntryList> {
    return this.journal.list({ userId: user.id, workspaceId }, query);
  }

  @Get(':date')
  get(
    @CurrentUser() user: AuthenticatedUser,
    @Param('workspaceId', uuid) workspaceId: string,
    @Param('date', date) day: string,
  ): Promise<JournalEntry> {
    return this.journal.get({ userId: user.id, workspaceId }, day);
  }

  /** Creates or replaces the day's entry. Send the whole entry; omitted sections become empty. */
  @Put(':date')
  save(
    @CurrentUser() user: AuthenticatedUser,
    @Param('workspaceId', uuid) workspaceId: string,
    @Param('date', date) day: string,
    @Body(new ZodValidationPipe(saveJournalEntrySchema))
    body: ParsedSaveJournalEntry,
  ): Promise<JournalEntry> {
    return this.journal.save({ userId: user.id, workspaceId }, day, body);
  }

  @Delete(':date')
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param('workspaceId', uuid) workspaceId: string,
    @Param('date', date) day: string,
  ): Promise<void> {
    return this.journal.remove({ userId: user.id, workspaceId }, day);
  }
}
