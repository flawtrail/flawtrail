import type { ContractWithTypeMaps, TypeMaps as TypeMapsOf } from "@prisma/orm-postgres/contract-types";
import { contractFromJson } from "@prisma/orm-postgres/static";
import type { AggregateTypes, CodecTypes, FieldInputTypes, FieldOutputTypes, Contract as Generated, QueryOperationTypes, StorageColumnInputTypes, StorageColumnTypes } from "./generated/contract";
import contractJson from "./generated/contract.json" with { type: "json" };

// What prisma/schema.prisma says, for the client. `prisma contract emit` writes the two files in generated/.

/** Prisma types a list as one that can't be changed. Each answer has its own, and the rest of the code says string[]. */
type Lists<Row> = { [Field in keyof Row]: Row[Field] extends readonly (infer Item)[] ? Item[] : Row[Field] };
type Rows = { public: { [Model in keyof FieldOutputTypes["public"]]: Lists<FieldOutputTypes["public"][Model]> } };

export type Contract = Omit<Generated, "__prismaSqlTypeMaps__"> &
  ContractWithTypeMaps<unknown, TypeMapsOf<CodecTypes, QueryOperationTypes, Rows, FieldInputTypes, StorageColumnTypes, StorageColumnInputTypes, AggregateTypes>>;
export const contract = contractFromJson<Contract>(contractJson);
