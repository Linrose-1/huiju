import { Body, Controller, Get, Header, HttpCode, Param, ParseUUIDPipe, Post, Query, Req, StreamableFile } from '@nestjs/common'
import { ApiCookieAuth, ApiHeader, ApiOkResponse, ApiProduces, ApiResponse, ApiTags } from '@nestjs/swagger'
import { ErrorDto, OkDto } from '../flow/dto.js'
import { ActivityModerationService } from '../flow/activity-moderation.js'
import { ActivityModerationHistoryDto, ActivityModerationInput, AdminActivityDto, AdminActivityListDto, AdminActivityQuery } from '../flow/activity-moderation-dto.js'
import { AdminService } from './service.js'
import { ActivityReportService } from './activity-report-service.js'
import { ActivityRegistrationExportImageDataDto, ActivityRegistrationExportInput, ActivityRegistrationExportOptionsDto, ActivityRegistrationListDto, ActivityRegistrationQuery, ActivityReportDto, BasicActivitySummaryListDto } from './activity-report-dto.js'
import { PageQuery } from '../flow/pagination.js'

type AdminRequest = { headers: { cookie?: string; origin?: string; 'x-csrf-token'?: string } }
const excelMimeType = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

@ApiTags('admin-activities') @ApiCookieAuth('admin_session')
@ApiResponse({ status: 400, type: ErrorDto }) @ApiResponse({ status: 401, type: ErrorDto })
@ApiResponse({ status: 403, type: ErrorDto }) @ApiResponse({ status: 404, type: ErrorDto })
@ApiResponse({ status: 409, type: ErrorDto }) @ApiResponse({ status: 503, type: ErrorDto })
@Controller('admin/activities')
export class AdminActivityController {
  constructor(private readonly admin: AdminService, private readonly activities: ActivityModerationService, private readonly reports: ActivityReportService) {}

  @Get(':id/report') @Header('Cache-Control', 'no-store') @ApiOkResponse({ type: ActivityReportDto })
  report(@Param('id', ParseUUIDPipe) id: string, @Req() request: AdminRequest) {
    return this.admin.withSession({ cookie: request.headers.cookie }, tx => this.reports.report(tx, id))
  }

  @Get(':id/registrations') @Header('Cache-Control', 'no-store') @ApiOkResponse({ type: ActivityRegistrationListDto })
  registrations(@Param('id', ParseUUIDPipe) id: string, @Query() query: ActivityRegistrationQuery, @Req() request: AdminRequest) {
    return this.admin.withSession({ cookie: request.headers.cookie }, tx => this.reports.registrations(tx, id, query))
  }

  @Get(':id/registrations/export-options') @Header('Cache-Control', 'private, no-store')
  @ApiOkResponse({ type: ActivityRegistrationExportOptionsDto })
  registrationExportOptions(@Param('id', ParseUUIDPipe) id: string, @Req() request: AdminRequest) {
    return this.admin.withSession({ cookie: request.headers.cookie }, tx => this.reports.registrationExportOptions(tx, id))
  }

  @Post(':id/registrations/export') @HttpCode(200)
  @Header('Cache-Control', 'private, no-store') @Header('X-Content-Type-Options', 'nosniff')
  @ApiHeader({ name: 'X-CSRF-Token', required: true }) @ApiProduces(excelMimeType)
  @ApiOkResponse({ schema: { type: 'string', format: 'binary' }, headers: { 'Content-Disposition': { schema: { type: 'string' } } } })
  async registrationExport(@Param('id', ParseUUIDPipe) id: string, @Body() input: ActivityRegistrationExportInput, @Req() request: AdminRequest) {
    const { filename, workbook } = await this.admin.withSession({
      cookie: request.headers.cookie, origin: request.headers.origin, csrfToken: request.headers['x-csrf-token'],
    }, tx => this.reports.registrationExport(tx, id, input), { write: true })
    const bytes = Buffer.from(await workbook.xlsx.writeBuffer())
    const encodedFilename = encodeURIComponent(filename).replace(/[!'()*]/g, char => `%${char.charCodeAt(0).toString(16).toUpperCase()}`)
    return new StreamableFile(bytes, {
      type: excelMimeType, length: bytes.length, disposition: `attachment; filename="registrations.xlsx"; filename*=UTF-8''${encodedFilename}`,
    })
  }

  @Post(':id/registrations/export-image-data') @HttpCode(200)
  @Header('Cache-Control', 'private, no-store') @Header('X-Content-Type-Options', 'nosniff')
  @ApiHeader({ name: 'X-CSRF-Token', required: true })
  @ApiOkResponse({ type: ActivityRegistrationExportImageDataDto })
  registrationExportImageData(@Param('id', ParseUUIDPipe) id: string, @Body() input: ActivityRegistrationExportInput, @Req() request: AdminRequest) {
    return this.admin.withSession({
      cookie: request.headers.cookie, origin: request.headers.origin, csrfToken: request.headers['x-csrf-token'],
    }, tx => this.reports.registrationExportImageData(tx, id, input), { write: true })
  }

  @Get() @Header('Cache-Control', 'no-store') @ApiOkResponse({ type: AdminActivityListDto })
  list(@Query() query: AdminActivityQuery, @Req() request: AdminRequest) {
    return this.admin.withSession({ cookie: request.headers.cookie }, tx => this.activities.list(tx, query))
  }

  @Get('summary') @Header('Cache-Control', 'private, no-store') @ApiOkResponse({ type: BasicActivitySummaryListDto })
  summary(@Query() page: PageQuery, @Req() request: AdminRequest) {
    return this.admin.withSession({ cookie: request.headers.cookie }, tx => this.reports.summary(tx, page), { allowBasic: true })
  }

  @Get(':id') @Header('Cache-Control', 'no-store') @ApiOkResponse({ type: AdminActivityDto })
  detail(@Param('id', ParseUUIDPipe) id: string, @Req() request: AdminRequest) {
    return this.admin.withSession({ cookie: request.headers.cookie }, tx => this.activities.detail(tx, id))
  }

  @Get(':id/operations') @Header('Cache-Control', 'no-store') @ApiOkResponse({ type: ActivityModerationHistoryDto })
  history(@Param('id', ParseUUIDPipe) id: string, @Query() query: AdminActivityQuery, @Req() request: AdminRequest) {
    return this.admin.withSession({ cookie: request.headers.cookie }, tx => this.reports.history(tx, id, query.offset))
  }

  @Post(':id/remove') @Header('Cache-Control', 'no-store') @HttpCode(200) @ApiOkResponse({ type: OkDto })
  @ApiHeader({ name: 'X-CSRF-Token', required: true })
  remove(@Param('id', ParseUUIDPipe) id: string, @Body() input: ActivityModerationInput, @Req() request: AdminRequest) {
    return this.change(id, 'remove', input, request)
  }

  @Post(':id/restore') @Header('Cache-Control', 'no-store') @HttpCode(200) @ApiOkResponse({ type: OkDto })
  @ApiHeader({ name: 'X-CSRF-Token', required: true })
  restore(@Param('id', ParseUUIDPipe) id: string, @Body() input: ActivityModerationInput, @Req() request: AdminRequest) {
    return this.change(id, 'restore', input, request)
  }

  private change(id: string, action: 'remove' | 'restore', input: ActivityModerationInput, request: AdminRequest) {
    return this.admin.withSession({ cookie: request.headers.cookie, origin: request.headers.origin, csrfToken: request.headers['x-csrf-token'] },
      (tx, account) => this.activities.change(tx, id, action, input.reason, account), { write: true })
  }
}
