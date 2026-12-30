// Colunas de products que o site público pode ler. NÃO incluir cost_price nem
// supplier_code: são segredo comercial e o papel anon não terá acesso a elas.
// O admin (logado) lê com '*'. Fica numa string só (sem +) para o supabase-js
// conseguir tipar o resultado.
export const PUBLIC_PRODUCT_COLUMNS = 'id, created_at, updated_at, name, slug, price, original_price, sale_price, on_sale, stock, image_url, gallery_urls, category, product_type, collection, collection_name, description, rarity, card_set, tags, brand, gtin, is_preorder, is_single, card_id, card_number, card_condition, card_language, card_extras';
