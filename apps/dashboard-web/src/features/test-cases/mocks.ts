import { UploadPreviewRow } from '@/features/test-cases/types';

export const uploadPreviewRowsMock: UploadPreviewRow[] = [
  { id: 1, scenario: 'Login with valid email', module: 'Authentication', expectedResult: 'User logged in successfully' },
  { id: 2, scenario: 'Login with invalid password', module: 'Authentication', expectedResult: 'Error message displayed' },
  { id: 3, scenario: 'Search product by name', module: 'Search', expectedResult: 'Product results shown' },
  { id: 4, scenario: 'Add item to cart', module: 'Shopping Cart', expectedResult: 'Selected item appears in cart' },
];
