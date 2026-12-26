/** In a customer filter or choice: the organisation itself. */
export const OWN_CUSTOMER = "own";
/** Whether a colleague can be on something for this customer (null: for the organisation itself). */
export const worksForCustomer = (p: { customers: string[] | null }, id: string | null): boolean => !p.customers || (!!id && p.customers.includes(id));
/** The id that the API wants, null for the organisation itself. */
export const customerId = (choice: string): string | null => (!choice || choice === OWN_CUSTOMER ? null : choice);
