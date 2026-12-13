import { createContext, useContext } from 'react';
import {
  EMPTY_STAFF_CAPABILITIES,
  type StaffCapabilities,
} from './management-navigation';

const ManagementCapabilitiesContext = createContext<StaffCapabilities | null>(null);

export const ManagementCapabilitiesProvider = ManagementCapabilitiesContext.Provider;

export function useManagementCapabilities(
  fallback: StaffCapabilities = EMPTY_STAFF_CAPABILITIES,
): StaffCapabilities {
  return useContext(ManagementCapabilitiesContext) ?? fallback;
}
