import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { buildXlsxBytes } from '../shared/spreadsheet.ts';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadCsvText(csvContent: string, filename: string) {
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  triggerDownload(blob, filename.endsWith('.csv') ? filename : `${filename}.csv`);
}

export function downloadTsvText(tsvContent: string, filename: string) {
  const blob = new Blob([tsvContent], { type: 'text/tab-separated-values;charset=utf-8;' });
  triggerDownload(blob, filename.endsWith('.txt') || filename.endsWith('.tsv') ? filename : `${filename}.txt`);
}

export function downloadXlsxBytes(bytes: Uint8Array, filename: string) {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  triggerDownload(blob, filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`);
}

export async function downloadSampleBulkImportWorkbook() {
  const headers = [
    'Seller SKU ID',
    'Brand',
    'Product Name',
    'Category',
    'Color',
    'Material',
    'Pack of',
    'Dimensions',
    'Weight',
    'MRP',
    'Selling Price',
    'Generic Name',
    'Country of Origin',
    'Main Image URL',
  ];
  const rows: Array<Record<string, string>> = [
    {
      'Seller SKU ID': 'BLK-PUFF-101',
      Brand: 'VelvetBloom',
      'Product Name': 'Triangle Velvet Powder Puff Set for Loose Setting Powder',
      Category: 'cosmetic_puffs_sponges',
      Color: 'Blush Pink & White',
      Material: 'Cotton Velvet',
      'Pack of': '6',
      Dimensions: '7 x 6.5 x 1.5 cm',
      Weight: '45 g',
      MRP: '499',
      'Selling Price': '249',
      'Generic Name': 'Cosmetic Powder Puff',
      'Country of Origin': 'India',
      'Main Image URL': `${window.location.origin}/src/assets/images/product_makeup_sponges_1796918570054.jpg`,
    },
    {
      'Seller SKU ID': 'BLK-SERUM-102',
      Brand: 'DermaClarity',
      'Product Name': '10% Niacinamide + 1% Zinc Pore Refining Face Serum 30ml',
      Category: 'beauty_personal_care',
      Color: 'Clear Serum in Amber Bottle',
      Material: 'Glass Dropper Bottle',
      'Pack of': '1',
      Dimensions: '4 x 4 x 10.5 cm',
      Weight: '92 g',
      MRP: '699',
      'Selling Price': '429',
      'Generic Name': 'Facial Serum',
      'Country of Origin': 'India',
      'Main Image URL': `${window.location.origin}/src/assets/images/product_vitamin_c_serum_1796918569828.jpg`,
    },
    {
      'Seller SKU ID': 'BLK-SPICE-103',
      Brand: 'KitchCraft',
      'Product Name': '8-Jar Revolving Stainless Steel Countertop Masala Rack',
      Category: 'home_kitchen',
      Color: 'Silver',
      Material: '304 Stainless Steel & Glass',
      'Pack of': '1',
      Dimensions: '18 x 18 x 21 cm',
      Weight: '1.35 kg',
      MRP: '1999',
      'Selling Price': '1099',
      'Generic Name': 'Kitchen Spice Organizer',
      'Country of Origin': 'India',
      'Main Image URL': `${window.location.origin}/src/assets/images/product_spice_rack_1796918571234.jpg`,
    },
    {
      'Seller SKU ID': 'BLK-USB-104',
      Brand: 'VoltEdge',
      'Product Name': '5-in-1 Aluminum USB-C Hub with 4K HDMI and 3x USB 3.0 Ports',
      Category: 'electronics_accessories',
      Color: 'Space Gray',
      Material: 'Anodized Aluminum',
      'Pack of': '1',
      Dimensions: '10.2 x 3.0 x 1.1 cm',
      Weight: '54 g',
      MRP: '2199',
      'Selling Price': '1249',
      'Generic Name': 'USB-C Hub Adapter',
      'Country of Origin': 'India',
      'Main Image URL': `${window.location.origin}/src/assets/images/product_usb_hub_1796918570942.jpg`,
    },
    {
      'Seller SKU ID': 'BLK-JWL-105',
      Brand: 'AureliaCarry',
      'Product Name': 'Mini Zipper Velvet Travel Earrings & Ring Organizer Box',
      Category: 'fashion_accessories',
      Color: 'Champagne Beige',
      Material: 'PU Vegan Leather & Velvet',
      'Pack of': '1',
      Dimensions: '10 x 10 x 5 cm',
      Weight: '140 g',
      MRP: '899',
      'Selling Price': '449',
      'Generic Name': 'Travel Jewelry Box',
      'Country of Origin': 'India',
      'Main Image URL': `${window.location.origin}/src/assets/images/product_jewelry_box_1796918574199.jpg`,
    },
  ];
  const bytes = await buildXlsxBytes(headers, rows, 'Bulk Products');
  downloadXlsxBytes(bytes, 'listing-genius-sample-bulk-5-skus.xlsx');
}
