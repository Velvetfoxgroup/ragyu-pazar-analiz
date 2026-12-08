import { ReportPdfService } from './report-pdf';
import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { getPool } from '@ragyu/core';
import { DB, AuthGuard, QueueService } from './infra';
import { AuthController } from './auth.controller';
import { UsersController } from './users.controller';
import { CatalogController } from './catalog.controller';
import { CompetitorsController } from './competitors.controller';
import { ReportsController } from './reports.controller';
import { MiscController } from './misc.controller';
import { OwnPricesController } from './own-prices.controller';
import { ExportController } from './export.controller';
import { AnnotationsController } from './annotations.controller';
import { PriceAlertsController } from './price-alerts.controller';
import { PricingController } from './pricing.controller';
import { SeasonController } from './season.controller';
import { DiscoveryController } from './discovery.controller';
import { MobileController } from './mobile.controller';
import { CampaignsController } from './campaigns.controller';
import { MarketingController } from './marketing.controller';
import { TopDiscountsController } from './top-discounts.controller';

@Module({
  controllers: [AuthController, UsersController, CatalogController, CompetitorsController, ReportsController, MiscController, OwnPricesController, ExportController, AnnotationsController, DiscoveryController, PriceAlertsController, PricingController, SeasonController, MobileController, CampaignsController, MarketingController, TopDiscountsController],
  providers: [{ provide: DB, useFactory: () => getPool() }, QueueService, ReportPdfService, { provide: APP_GUARD, useClass: AuthGuard }],
})
export class AppModule {}
