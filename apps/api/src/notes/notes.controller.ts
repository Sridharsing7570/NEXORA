import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  createNoteSchema,
  listNotesQuerySchema,
  updateNoteSchema,
  type Note,
  type NoteList,
} from '@repo/api';

import { CurrentUser, type AuthenticatedUser } from '../common/auth.decorators';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import {
  NotesService,
  type ParsedCreateNote,
  type ParsedListQuery,
  type ParsedUpdateNote,
} from './notes.service';

// Any UUID version: ids are UUIDv7 from the database, or client-generated.
const uuid = new ParseUUIDPipe();

@Controller('workspaces/:workspaceId/notes')
export class NotesController {
  constructor(private readonly notes: NotesService) {}

  /** Notes in the workspace, most recently edited first. `?view=active|archived|favorites|trash`. */
  @Get()
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Param('workspaceId', uuid) workspaceId: string,
    @Query(new ZodValidationPipe(listNotesQuerySchema)) query: ParsedListQuery,
  ): Promise<NoteList> {
    return this.notes.list({ userId: user.id, workspaceId }, query);
  }

  @Post()
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Param('workspaceId', uuid) workspaceId: string,
    @Body(new ZodValidationPipe(createNoteSchema)) body: ParsedCreateNote,
  ): Promise<Note> {
    return this.notes.create({ userId: user.id, workspaceId }, body);
  }

  /** The note with its blocks. Trashed notes can still be opened. */
  @Get(':noteId')
  get(
    @CurrentUser() user: AuthenticatedUser,
    @Param('workspaceId', uuid) workspaceId: string,
    @Param('noteId', uuid) noteId: string,
  ): Promise<Note> {
    return this.notes.get({ userId: user.id, workspaceId }, noteId);
  }

  /** Title, icon, archive, favorite and/or the full block list. */
  @Patch(':noteId')
  update(
    @CurrentUser() user: AuthenticatedUser,
    @Param('workspaceId', uuid) workspaceId: string,
    @Param('noteId', uuid) noteId: string,
    @Body(new ZodValidationPipe(updateNoteSchema)) body: ParsedUpdateNote,
  ): Promise<Note> {
    return this.notes.update({ userId: user.id, workspaceId }, noteId, body);
  }

  /** Moves the note and its sub-notes to the trash. */
  @Delete(':noteId')
  @HttpCode(HttpStatus.NO_CONTENT)
  trash(
    @CurrentUser() user: AuthenticatedUser,
    @Param('workspaceId', uuid) workspaceId: string,
    @Param('noteId', uuid) noteId: string,
  ): Promise<void> {
    return this.notes.trash({ userId: user.id, workspaceId }, noteId);
  }

  @Post(':noteId/restore')
  @HttpCode(HttpStatus.OK)
  restore(
    @CurrentUser() user: AuthenticatedUser,
    @Param('workspaceId', uuid) workspaceId: string,
    @Param('noteId', uuid) noteId: string,
  ): Promise<Note> {
    return this.notes.restore({ userId: user.id, workspaceId }, noteId);
  }

  /** Only for notes already in the trash; cannot be undone. */
  @Delete(':noteId/permanent')
  @HttpCode(HttpStatus.NO_CONTENT)
  deletePermanently(
    @CurrentUser() user: AuthenticatedUser,
    @Param('workspaceId', uuid) workspaceId: string,
    @Param('noteId', uuid) noteId: string,
  ): Promise<void> {
    return this.notes.deletePermanently({ userId: user.id, workspaceId }, noteId);
  }
}
