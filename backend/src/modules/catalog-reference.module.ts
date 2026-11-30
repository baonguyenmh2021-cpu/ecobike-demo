import { Module } from '@nestjs/common';
import { DatabaseModule } from '../database/database.module';
import { BrandsController } from './brands/brands.controller';
import { BrandsRepository } from './brands/brands.repository';
import { BrandsService } from './brands/brands.service';
import { CategoriesController } from './categories/categories.controller';
import { CategoriesRepository } from './categories/categories.repository';
import { CategoriesService } from './categories/categories.service';
import { VehicleTypesController } from './vehicle-types/vehicle-types.controller';
import { VehicleTypesRepository } from './vehicle-types/vehicle-types.repository';
import { VehicleTypesService } from './vehicle-types/vehicle-types.service';

@Module({
  imports: [DatabaseModule],
  controllers: [BrandsController, CategoriesController, VehicleTypesController],
  providers: [BrandsRepository, BrandsService, CategoriesRepository,
    CategoriesService, VehicleTypesRepository, VehicleTypesService],
  exports: [BrandsService, CategoriesService, VehicleTypesService],
})
export class CatalogReferenceModule {}
