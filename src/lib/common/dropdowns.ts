import { Property, type DropdownOption } from '@activepieces/pieces-framework';
import { listPage, type Entity, type Send } from '../api/netlicensing';
import { netLicensingAuth, sendFor } from '../auth';

/** 100 entries per page: without a search term the first 1,000 entries are offered. */
const BROWSE_PAGES = 10;
/** The API cannot search by name, so a search reads pages until enough entries match. */
const SEARCH_PAGES = 100;
const SEARCH_MATCHES = 100;

function toOption(item: Entity): DropdownOption<string> {
  const value = String(item['number'] ?? item['name']);
  // Licenses often share a name, so their customer helps to tell them apart.
  const detail = [item['number'], item['licenseeNumber']].filter(Boolean).join(', ');
  return { label: item['name'] && item['number'] ? `${item['name']} (${detail})` : value, value };
}

export async function loadOptions(
  send: Send,
  resource: string,
  operation: string,
  search = '',
): Promise<{ options: DropdownOption<string>[]; more: boolean }> {
  const wanted = search.trim().toLowerCase();
  const options: DropdownOption<string>[] = [];
  const pages = wanted ? SEARCH_PAGES : BROWSE_PAGES;
  for (let page = 0; page < pages; page++) {
    const { items, totalPages } = await listPage(send, resource, operation, page);
    options.push(...items.map(toOption).filter((o) => o.label.toLowerCase().includes(wanted)));
    if (items.length === 0 || page + 1 >= totalPages) return { options, more: false };
    if (wanted && options.length >= SEARCH_MATCHES) break;
  }
  return { options, more: true };
}

const optionsFor =
  (resource: string, operation: string) =>
  async ({ auth }: { auth?: unknown }, context?: { searchValue?: string }) => {
    if (!auth) {
      return { disabled: true, options: [], placeholder: 'Connect your NetLicensing account first' };
    }
    try {
      const { options, more } = await loadOptions(
        sendFor(auth),
        resource,
        operation,
        context?.searchValue,
      );
      return {
        disabled: false,
        options,
        ...(more ? { placeholder: 'Not all entries are shown. Type to search.' } : {}),
      };
    } catch (error) {
      return { disabled: true, options: [], placeholder: (error as Error).message };
    }
  };

interface DropdownParams<R extends boolean> {
  displayName: string;
  required: R;
  description?: string;
}

export function entityDropdown<R extends boolean>(
  resource: string,
  params: DropdownParams<R>,
  operation = 'list',
) {
  return Property.Dropdown({
    auth: netLicensingAuth,
    refreshers: [],
    refreshOnSearch: true,
    ...params,
    options: optionsFor(resource, operation),
  });
}

export function licenseTemplatesDropdown<R extends boolean>(params: DropdownParams<R>) {
  return Property.MultiSelectDropdown({
    auth: netLicensingAuth,
    refreshers: [],
    refreshOnSearch: true,
    ...params,
    options: optionsFor('licenseTemplate', 'list'),
  });
}
