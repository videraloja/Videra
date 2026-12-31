"use client";

import { useState, useRef } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabaseClient";
import AuthGuard from "@/app/components/AuthGuard";
import ThemeToggle from "@/app/components/ThemeToggle";
import { getPokemonCollectionsForAdmin } from '@/lib/collections';
import { compressImage, formatFileSize } from '@/lib/imageCompression';
import { revalidateProductPages } from '@/lib/revalidateProduct';
import { receiveStock } from '@/lib/depositoService';

// Componente principal com toda a lógica existente
function NewProductContent() {
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [loading, setLoading] = useState(false);
  const [collectionName, setCollectionName] = useState(''); // 🆕 State para o nome da coleção
  const [uploading, setUploading] = useState(false);
  const [compressionInfo, setCompressionInfo] = useState<string>('');
  const [galleryUrls, setGalleryUrls] = useState<string[]>([]);
  const [uploadingGallery, setUploadingGallery] = useState(false);
  const [galleryCompressionInfo, setGalleryCompressionInfo] = useState<string>('');
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const [formData, setFormData] = useState({
    name: "",
    price: "",
    shelf_qty: "",
    deposito_qty: "",
    supplier_code: "",
    cost_price: "",
    image_url: "",
    category: "", // 🆕 NOVO CAMPO
    product_type: "", // 🆕 NOVO CAMPO
    collection: "", // 🆕 NOVO CAMPO
    collection_name: "",
    rarity: "", // 🆕 NOVO CAMPO
    card_set: "", // 🆕 NOVO CAMPO
    brand: "", // 🆕 MARCA/FABRICANTE (usado no JSON-LD e no feed do Google Merchant Center)
    gtin: "", // 🆕 CÓDIGO DE BARRAS (EAN-13) impresso na embalagem
    description: "",
    tags: [] as string[], // 🆕 NOVO CAMPO
    is_preorder: false // 🆕 CAMPO PARA PRÉ-VENDA
  });
  const [previewUrl, setPreviewUrl] = useState("");

  // 🆕 Função para gerar slug a partir do nome da coleção
  const generateSlug = (text: string) => {
    if (!text) return '';
    return text
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^\w\s-]/g, '')
      .replace(/\s+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '')
      .trim();
  };

  // Gera um slug \u00fanico para o produto (URL da p\u00e1gina /produto/[slug]),
  // adicionando -2, -3... em caso de colis\u00e3o com outro produto.
  const generateUniqueProductSlug = async (name: string): Promise<string> => {
    const baseSlug = generateSlug(name);
    let slug = baseSlug;
    let suffix = 2;
    while (true) {
      const { data } = await supabase.from('products').select('id').eq('slug', slug).limit(1);
      if (!data || data.length === 0) return slug;
      slug = `${baseSlug}-${suffix}`;
      suffix++;
    }
  };

  // Função para fazer upload da imagem (capa)
  const handleImageUpload = async (file: File) => {
    setUploading(true);
    setCompressionInfo('');

    try {
      const compressed = await compressImage(file);
      setCompressionInfo(
        compressed.skipped
          ? `Imagem já era pequena (${formatFileSize(compressed.originalSize)}) — enviada sem reprocessar.`
          : `${formatFileSize(compressed.originalSize)} → ${formatFileSize(compressed.compressedSize)} (WebP)`
      );

      const fileExt = compressed.file.name.split('.').pop();
      const fileName = `${Math.random().toString(36).substring(2)}_${Date.now()}.${fileExt}`;
      const filePath = `products/${fileName}`;

      const { error: uploadError } = await supabase.storage
        .from('product-images')
        .upload(filePath, compressed.file);

      if (uploadError) throw uploadError;

      const { data: urlData } = supabase.storage
        .from('product-images')
        .getPublicUrl(filePath);

      setFormData(prev => ({ ...prev, image_url: urlData.publicUrl }));
      setPreviewUrl(urlData.publicUrl);

    } catch (error) {
      console.error("Erro no upload:", error);
      alert("Erro ao fazer upload da imagem");
    } finally {
      setUploading(false);
    }
  };

  // Upload de imagens extras da galeria — mesmo bucket, mesma compressão, só
  // acrescenta a URL na lista (não mexe em image_url, que continua sendo a capa).
  const handleGalleryFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      alert("Por favor, selecione apenas imagens");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      alert("A imagem deve ter no máximo 5MB");
      return;
    }

    setUploadingGallery(true);
    setGalleryCompressionInfo('');

    try {
      const compressed = await compressImage(file);
      setGalleryCompressionInfo(
        compressed.skipped
          ? `Imagem já era pequena (${formatFileSize(compressed.originalSize)}) — enviada sem reprocessar.`
          : `${formatFileSize(compressed.originalSize)} → ${formatFileSize(compressed.compressedSize)} (WebP)`
      );

      const fileExt = compressed.file.name.split('.').pop();
      const fileName = `${Math.random().toString(36).substring(2)}_${Date.now()}.${fileExt}`;
      const filePath = `products/${fileName}`;

      const { error: uploadError } = await supabase.storage
        .from('product-images')
        .upload(filePath, compressed.file);

      if (uploadError) throw uploadError;

      const { data: urlData } = supabase.storage
        .from('product-images')
        .getPublicUrl(filePath);

      setGalleryUrls(prev => [...prev, urlData.publicUrl]);
    } catch (error) {
      console.error("Erro no upload da galeria:", error);
      alert("Erro ao fazer upload da imagem");
    } finally {
      setUploadingGallery(false);
      if (galleryInputRef.current) galleryInputRef.current.value = "";
    }
  };

  // Só tira da lista — o arquivo continua no Storage (órfão é inofensivo,
  // apagar é que é risco: poderia ser a mesma imagem usada em outro lugar).
  const removeGalleryImage = (index: number) => {
    setGalleryUrls(prev => prev.filter((_, i) => i !== index));
  };

  const moveGalleryImage = (index: number, direction: -1 | 1) => {
    setGalleryUrls(prev => {
      const next = [...prev];
      const target = index + direction;
      if (target < 0 || target >= next.length) return next;
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      // Verifica se é uma imagem
      if (!file.type.startsWith('image/')) {
        alert("Por favor, selecione apenas imagens");
        return;
      }

      // Verifica tamanho (máximo 5MB)
      if (file.size > 5 * 1024 * 1024) {
        alert("A imagem deve ter no máximo 5MB");
        return;
      }

      handleImageUpload(file);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);

    try {
      const slug = await generateUniqueProductSlug(formData.name);

      const productData = {
        name: formData.name,
        slug,
        price: parseFloat(formData.price),
        // Nasce com 0: as quantidades iniciais entram logo abaixo por
        // receive_stock, que grava o log (aparece em ENTRADAS no relatório).
        stock: 0,
        supplier_code: formData.supplier_code || null,
        cost_price: formData.cost_price ? parseFloat(formData.cost_price) : null,
        image_url: formData.image_url || null,
        category: formData.category || null, // 🆕 NOVO CAMPO
        product_type: formData.product_type || null, // 🆕 NOVO CAMPO
        collection: formData.collection || null, // 🆕 NOVO CAMPO
        collection_name: formData.collection_name || null,
        rarity: formData.rarity || null, // 🆕 NOVO CAMPO
        card_set: formData.card_set || null, // 🆕 NOVO CAMPO
        brand: formData.brand || null, // 🆕 MARCA/FABRICANTE
        description: formData.description || null,
        gtin: formData.gtin || null, // 🆕 CÓDIGO DE BARRAS (EAN-13)
        tags: formData.tags.length > 0 ? formData.tags : null, // 🆕 NOVO CAMPO
        is_preorder: formData.is_preorder, // 🆕 SALVAR ESTADO DE PRÉ-VENDA
        gallery_urls: galleryUrls.length > 0 ? galleryUrls : null // 🆕 GALERIA DA PÁGINA DE PRODUTO
      };

      const { data: created, error } = await supabase
        .from("products")
        .insert([productData])
        .select('id')
        .single();

      if (error) throw error;

      const toShelf = parseInt(formData.shelf_qty) || 0;
      const toReserve = parseInt(formData.deposito_qty) || 0;
      if (toShelf > 0 || toReserve > 0) {
        try {
          await receiveStock([{ product_id: created.id, to_shelf: toShelf, to_reserve: toReserve }]);
        } catch (stockError: any) {
          // O produto já existe; só o estoque inicial não entrou.
          alert(`Produto criado, mas o estoque inicial NÃO foi lançado (está com 0).\n\n${stockError?.message || stockError}\n\nLance pela tela Entrada de mercadoria.`);
          router.back();
          return;
        }
      }

      // Não bloqueia nem quebra o salvamento se falhar — só loga.
      await revalidateProductPages(slug, formData.category);

      alert("Produto adicionado com sucesso!");
      router.back();

    } catch (error: any) {
      console.error("Erro ao adicionar produto:", error);
      const detail = error?.message || error?.error_description || JSON.stringify(error);
      alert(`Erro ao adicionar produto:\n\n${detail}`);
    } finally {
      setLoading(false);
    }
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    const { name, value, type } = e.target;

    if (type === 'checkbox') {
      const checked = (e.target as HTMLInputElement).checked;
      setFormData(prev => ({ ...prev, [name]: checked }));
      return;
    }

    setFormData(prev => ({
      ...prev,
      [name]: value
    }));

    // Atualiza preview se for URL manual
    if (name === "image_url") {
      setPreviewUrl(value);
    }
  };

  const removeImage = () => {
    setFormData(prev => ({ ...prev, image_url: "" }));
    setPreviewUrl("");
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  // 🆕 Handler para o campo de coleção
  const handleCollectionNameChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const newName = e.target.value;
    setCollectionName(newName);

    // Slug (collection) é só o identificador técnico; collection_name guarda o
    // nome exatamente como digitado (com acento e maiúsculas), pra exibir na
    // página do produto sem depender de uma lista fixa no código.
    const slug = generateSlug(newName);
    setFormData(prev => ({ ...prev, collection: slug, collection_name: newName }));
  };

  // 🆕 FUNÇÃO PARA LIDAR COM TAGS
  const handleTagsChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const tagsArray = e.target.value.split(',').map(tag => tag.trim()).filter(tag => tag);
    setFormData(prev => ({ ...prev, tags: tagsArray }));
  };

  // 🎨 ESTILOS QUE RESPEITAM O TEMA
  const sectionStyle = {
    background: 'var(--bg-secondary)',
    padding: '20px',
    borderRadius: '12px',
    border: '2px solid var(--border-color)',
    margin: '8px 0'
  };

  const titleStyle = {
    color: 'var(--text-primary)',
    marginBottom: '16px',
    fontSize: '18px',
    fontWeight: '600',
    display: 'flex',
    alignItems: 'center',
    gap: '8px'
  };

  const labelStyle = { 
    display: "block", 
    marginBottom: 8, 
    fontWeight: 600,
    color: 'var(--text-primary)'
  };

  const inputStyle = {
    width: "100%",
    padding: "12px",
    border: "1px solid var(--border-color)",
    borderRadius: 6,
    fontSize: 16,
    background: 'var(--bg-card)',
    color: 'var(--text-primary)'
  };

  const smallInputStyle = {
    width: "100%",
    padding: "10px",
    border: "1px solid var(--border-color)",
    borderRadius: 6,
    fontSize: 14,
    background: 'var(--bg-card)',
    color: 'var(--text-primary)'
  };

  return (
    <div style={{ 
      padding: 24, 
      maxWidth: 600, 
      margin: "0 auto",
      background: 'var(--bg-primary)',
      color: 'var(--text-primary)',
      minHeight: '100vh'
    }}>
      {/* Cabeçalho */}
      <div style={{ marginBottom: 24 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 16 }}>
          <button
            onClick={() => router.push("/admin/products")}
            style={{
              background: '#6b7280',
              color: 'white',
              padding: '8px 16px',
              border: 'none',
              borderRadius: 6,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: 8
            }}
          >
            ← Voltar para Produtos
          </button>
          <ThemeToggle />
        </div>
        
        <h1 style={{ 
          fontSize: 24, 
          fontWeight: 700,
          color: 'var(--text-primary)',
          margin: 0
        }}>
          ➕ Adicionar Novo Produto
        </h1>
      </div>

      {/* Formulário */}
      <form onSubmit={handleSubmit} style={{ 
        background: 'var(--bg-card)', 
        padding: 24, 
        borderRadius: 12, 
        boxShadow: 'var(--shadow)',
        border: '1px solid var(--border-color)'
      }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          
          <div>
            <label style={labelStyle}>
              Nome do Produto *
            </label>
            <input
              type="text"
              name="name"
              value={formData.name}
              onChange={handleChange}
              required
              style={inputStyle}
              placeholder="Ex: Box Arco-Íris Pokémon"
            />
          </div>

          {/* 🆕 SEÇÃO DE CATEGORIA */}
          <div>
            <label style={labelStyle}>
              Categoria
            </label>
            <select
              name="category"
              value={formData.category}
              onChange={handleChange}
              style={inputStyle}
            >
              <option value="">Selecione uma categoria</option>
              <option value="pokemon">Pokémon TCG</option>
              <option value="board-games">Jogos de Tabuleiro</option>
              <option value="acessorios">Acessórios TCG</option>
              <option value="hot-wheels">Hot Wheels</option>
            </select>
          </div>

          {/* 🆕 MARCA / FABRICANTE */}
          <div>
            <label style={labelStyle}>
              Marca (fabricante)
            </label>
            <input
              type="text"
              name="brand"
              value={formData.brand}
              onChange={handleChange}
              style={inputStyle}
              placeholder="Ex: Mattel, Dragon Shield, Copag..."
            />
            <small style={{ color: 'var(--text-secondary)', fontSize: '12px', display: 'block', marginTop: '4px' }}>
              Usado no Google (dados estruturados e feed de produtos). Deixe em branco se não souber — Pokémon TCG e Hot Wheels já são preenchidos automaticamente pela categoria.
            </small>
          </div>

          {/* 🆕 GTIN / CÓDIGO DE BARRAS */}
          <div>
            <label style={labelStyle}>
              Código de barras (GTIN/EAN-13)
            </label>
            <input
              type="text"
              name="gtin"
              value={formData.gtin}
              onChange={handleChange}
              style={inputStyle}
              placeholder="Ex: 7898357420123"
            />
            <small style={{ color: 'var(--text-secondary)', fontSize: '12px', display: 'block', marginTop: '4px' }}>
              O código de barras impresso na embalagem do produto. Usado no feed do Google Merchant Center. Deixe em branco se não tiver à mão.
            </small>
          </div>

          {/* 🆕 DESCRIÇÃO */}
          <div>
            <label style={labelStyle}>
              Descrição do Produto
            </label>
            <textarea
              name="description"
              value={formData.description}
              onChange={handleChange}
              rows={6}
              style={{ ...inputStyle, resize: 'vertical', fontFamily: 'inherit', minHeight: 140 }}
              placeholder="Texto que aparece na página individual do produto..."
            />
            <small style={{ color: 'var(--text-secondary)', fontSize: '12px', display: 'block', marginTop: '4px' }}>
              {formData.description.length} caracteres
            </small>
          </div>

          {/* 🆕 SEÇÃO DE PRÉ-VENDA */}
          <div style={{...sectionStyle, background: 'var(--accent-color)', border: '2px solid var(--accent-hover)'}}>
            <h3 style={{...titleStyle, color: 'white'}}>
              📦 Configurações de Pré-venda
            </h3>
            <label style={{
              display: 'flex',
              alignItems: 'center',
              gap: '12px',
              cursor: 'pointer',
              color: 'white',
              fontWeight: 600
            }}>
              <input
                type="checkbox"
                name="is_preorder"
                checked={formData.is_preorder}
                onChange={handleChange}
                style={{ width: '20px', height: '20px' }}
              />
              Marcar este produto como PRÉ-VENDA (ocultará o estoque e da vitrine principal)
            </label>
          </div>

          {/* 🆕 CAMPOS ESPECÍFICOS PARA POKÉMON TCG */}
          {formData.category === 'pokemon' && (
            <div style={sectionStyle}>
              <h3 style={titleStyle}>
                ⚡ Configurações Pokémon TCG
              </h3>
              
              <div style={{
                display: 'grid',
                gridTemplateColumns: '1fr 1fr',
                gap: '16px'
              }}>
                {/* Product Type */}
                <div>
                  <label style={{ 
                    ...labelStyle,
                    fontSize: '14px'
                  }}>
                    Tipo de Produto
                  </label>
                  <select 
                    name="product_type"
                    value={formData.product_type}
                    onChange={handleChange}
                    style={smallInputStyle}
                  >
                    <option value="">Selecione o tipo</option>
                    <option value="deck">Deck</option>
                    <option value="booster-pack">Unitario</option>
                    <option value="booster-box">Booster Box</option>
                    <option value="elite-trainer-box">ETB</option>
                    <option value="single">Carta Avulsa</option>
                    <option value="collection-box">Box</option>
                    <option value="mini-box">Mini Box</option>
                    <option value="triple-box">Triple</option>
                    <option value="quadruple-box">Quadruple</option>
                    <option value="accessory">Acessório Pokémon</option>
                  </select>
                </div>

                {/* Collection */}
<div>
  <label style={{ 
    ...labelStyle,
    fontSize: '14px'
  }}>
    Coleção
  </label>
  <input
    list="collections-list"
    name="collection_name"
    value={collectionName}
    onChange={handleCollectionNameChange}
    style={smallInputStyle}
    placeholder="Digite ou selecione uma coleção"
  />
  <datalist id="collections-list">
      {getPokemonCollectionsForAdmin().map(collection => (
        <option key={collection.id} value={collection.name} />
      ))}
  </datalist>
  <small style={{ color: 'var(--text-secondary)', fontSize: '12px', display: 'block', marginTop: '4px' }}>
    ID da coleção a ser salvo: <strong>{formData.collection || '(nenhum)'}</strong>
  </small>
</div>

                {/* Rarity */}
                <div>
                  <label style={{ 
                    ...labelStyle,
                    fontSize: '14px'
                  }}>
                    Raridade
                  </label>
                  <select 
                    name="rarity"
                    value={formData.rarity}
                    onChange={handleChange}
                    style={smallInputStyle}
                  >
                    <option value="">Selecione a raridade</option>
                    <option value="common">Comum</option>
                    <option value="uncommon">Incomum</option>
                    <option value="rare">Rara</option>
                    <option value="holo-rare">Rara Holo</option>
                    <option value="ultra-rare">Ultra Rara</option>
                    <option value="secret-rare">Rara Secreta</option>
                    <option value="rainbow-rare">Rainbow Rare</option>
                    <option value="pre-constructed">Pré-construído</option>
                    <option value="booster-pack">Booster Pack</option>
                  </select>
                </div>

                {/* Card Set */}
                <div>
                  <label style={{ 
                    ...labelStyle,
                    fontSize: '14px'
                  }}>
                    Set de Cartas
                  </label>
                  <input
                    type="text"
                    name="card_set"
                    value={formData.card_set}
                    onChange={handleChange}
                    placeholder="Ex: Base Set, Fusion Strike"
                    style={smallInputStyle}
                  />
                </div>
              </div>

              {/* Tags */}
              <div style={{ marginTop: '16px' }}>
                <label style={{ 
                  ...labelStyle,
                  fontSize: '14px'
                }}>
                  Tags (separadas por vírgula)
                </label>
                <input
                  type="text"
                  value={formData.tags.join(', ')}
                  onChange={handleTagsChange}
                  placeholder="Ex: vmax, full-art, first-edition, charizard"
                  style={smallInputStyle}
                />
                <small style={{ 
                  color: 'var(--text-secondary)', 
                  fontSize: '12px', 
                  display: 'block', 
                  marginTop: '4px' 
                }}>
                  Use tags para busca avançada: vmax, full-art, rainbow, etc.
                </small>
              </div>
            </div>
          )}

          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 16 }}>
            <div>
              <label style={labelStyle}>
                Preço de Venda (R$) *
              </label>
              <input
                type="number"
                name="price"
                value={formData.price}
                onChange={handleChange}
                required
                min="0"
                step="0.01"
                style={inputStyle}
                placeholder="0.00"
                onWheel={(e) => e.currentTarget.blur()}
              />
            </div>
            <div>
              <label style={labelStyle}>
                Vitrine inicial
              </label>
              <input
                type="number"
                name="shelf_qty"
                value={formData.shelf_qty}
                onChange={handleChange}
                min="0"
                style={inputStyle}
                placeholder="0"
                onWheel={(e) => e.currentTarget.blur()}
              />
            </div>
            <div>
              <label style={labelStyle}>
                Depósito inicial
              </label>
              <input
                type="number"
                name="deposito_qty"
                value={formData.deposito_qty}
                onChange={handleChange}
                min="0"
                style={inputStyle}
                placeholder="0"
                onWheel={(e) => e.currentTarget.blur()}
              />
              <small style={{ color: 'var(--text-secondary)', fontSize: 12 }}>Guardado na loja, não aparece no site.</small>
            </div>
          </div>

          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
            <div>
              <label style={labelStyle}>
                Código do Fornecedor
              </label>
              <input
                type="text"
                name="supplier_code"
                value={formData.supplier_code}
                onChange={handleChange}
                style={inputStyle}
                placeholder="Ex: PKM-001"
              />
            </div>
            <div>
              <label style={labelStyle}>
                Preço de Custo (R$)
              </label>
              <input
                type="number"
                name="cost_price"
                value={formData.cost_price}
                onChange={handleChange}
                min="0"
                step="0.01"
                style={inputStyle}
                placeholder="0.00"
                onWheel={(e) => e.currentTarget.blur()}
              />
            </div>
          </div>

          {/* 🆕 CAMPOS ESPECÍFICOS PARA JOGOS DE TABULEIRO */}
{formData.category === 'board-games' && (
  <div style={sectionStyle}>
    <h3 style={titleStyle}>
      🎲 Configurações Jogos de Tabuleiro
    </h3>
    
    {/* Tipo de Jogo */}
    <div style={{ marginBottom: '16px' }}>
      <label style={{ 
        ...labelStyle,
        fontSize: '14px'
      }}>
        Tipo de Jogo *
      </label>
      <select 
        name="product_type"
        value={formData.product_type}
        onChange={handleChange}
        style={inputStyle}
        required
      >
        <option value="">Selecione o tipo</option>
        <option value="tabuleiro">Tabuleiro</option>
        <option value="carta">Cartas</option>
        <option value="baralho">Baralhos</option>
        <option value="outro">Outro</option>
      </select>
      <small style={{ 
        color: 'var(--text-secondary)', 
        fontSize: '12px', 
        display: 'block', 
        marginTop: '4px' 
      }}>
        Este campo define em qual filtro o jogo aparecerá
      </small>
    </div>

    {/* Número de Jogadores */}
    <div style={{ marginBottom: '16px' }}>
      <label style={{ 
        ...labelStyle,
        fontSize: '14px'
      }}>
        Número de Jogadores (opcional)
      </label>
      <input
        type="text"
        name="card_set" // 🎯 REUSANDO CAMPO EXISTENTE
        value={formData.card_set}
        onChange={handleChange}
        placeholder="Ex: 2-4 jogadores"
        style={inputStyle}
      />
    </div>

    {/* Idade Recomendada */}
    <div style={{ marginBottom: '16px' }}>
      <label style={{ 
        ...labelStyle,
        fontSize: '14px'
      }}>
        Idade Recomendada (opcional)
      </label>
      <input
        type="text"
        name="rarity" // 🎯 REUSANDO CAMPO EXISTENTE
        value={formData.rarity}
        onChange={handleChange}
        placeholder="Ex: 8+ anos"
        style={inputStyle}
      />
    </div>

    {/* Tags para Jogos */}
    <div>
      <label style={{ 
        ...labelStyle,
        fontSize: '14px'
      }}>
        Tags (separadas por vírgula)
      </label>
      <input
        type="text"
        value={formData.tags.join(', ')}
        onChange={handleTagsChange}
        placeholder="Ex: estratégia, família, party, cooperativo, clássico"
        style={inputStyle}
      />
      <small style={{ 
        color: 'var(--text-secondary)', 
        fontSize: '12px', 
        display: 'block', 
        marginTop: '4px' 
      }}>
        Use tags para classificação: estratégia, cartas, tabuleiro, party, etc.
      </small>
    </div>
  </div>
)}

          {/* SEÇÃO DE UPLOAD DE IMAGEM (MANTIDA ORIGINAL) */}
          <div>
            <label style={labelStyle}>
              Imagem do Produto
            </label>
            
            {/* Upload por arquivo */}
            <div style={{ marginBottom: 12 }}>
              <label style={{ 
                display: "block", 
                marginBottom: 4, 
                color: 'var(--text-secondary)', 
                fontSize: 14 
              }}>
                Fazer upload:
              </label>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleFileChange}
                disabled={uploading}
                style={{
                  width: "100%",
                  padding: "8px",
                  border: "1px dashed var(--border-color)",
                  borderRadius: 6,
                  background: uploading ? 'var(--bg-secondary)' : 'var(--bg-card)',
                  color: 'var(--text-primary)',
                  opacity: uploading ? 0.6 : 1
                }}
              />
              {uploading && <p style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>Fazendo upload...</p>}
              {!uploading && compressionInfo && <p style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>📦 {compressionInfo}</p>}
            </div>

            {/* Ou por URL */}
            <div>
              <label style={{ 
                display: "block", 
                marginBottom: 4, 
                color: 'var(--text-secondary)', 
                fontSize: 14 
              }}>
                Ou usar URL:
              </label>
              <input
                type="url"
                name="image_url"
                value={formData.image_url}
                onChange={handleChange}
                style={inputStyle}
                placeholder="https://exemplo.com/imagem.jpg"
              />
            </div>
          </div>

          {/* Pré-visualização (MANTIDA ORIGINAL) */}
          {(previewUrl || formData.image_url) && (
            <div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                <label style={labelStyle}>
                  Pré-visualização:
                </label>
                <button
                  type="button"
                  onClick={removeImage}
                  style={{
                    background: "#ef4444",
                    color: "white",
                    padding: "4px 8px",
                    border: "none",
                    borderRadius: 4,
                    cursor: "pointer",
                    fontSize: 12
                  }}
                >
                  Remover
                </button>
              </div>
              <img
                src={previewUrl || formData.image_url}
                alt="Pré-visualização"
                style={{
                  maxWidth: "200px",
                  maxHeight: "200px",
                  borderRadius: 8,
                  border: "1px solid var(--border-color)"
                }}
                onError={(e) => {
                  e.currentTarget.style.display = 'none';
                }}
              />
            </div>
          )}

          {/* 🆕 GALERIA — imagens extras que só aparecem na página individual do produto */}
          <div>
            <label style={labelStyle}>
              Imagens Extras (galeria da página do produto)
            </label>
            <p style={{ fontSize: 12, color: 'var(--text-secondary)', marginBottom: 8 }}>
              A imagem de capa acima continua sendo a que aparece na vitrine, no feed do Google e no carrinho. Estas aqui só aparecem como miniaturas na página do produto.
            </p>
            <input
              ref={galleryInputRef}
              type="file"
              accept="image/*"
              onChange={handleGalleryFileChange}
              disabled={uploadingGallery}
              style={{
                width: "100%",
                padding: "8px",
                border: "1px dashed var(--border-color)",
                borderRadius: 6,
                background: uploadingGallery ? 'var(--bg-secondary)' : 'var(--bg-card)',
                color: 'var(--text-primary)',
                opacity: uploadingGallery ? 0.6 : 1,
                marginBottom: 8
              }}
            />
            {uploadingGallery && <p style={{ fontSize: 12, color: 'var(--text-secondary)' }}>Fazendo upload...</p>}
            {!uploadingGallery && galleryCompressionInfo && <p style={{ fontSize: 12, color: 'var(--text-secondary)' }}>📦 {galleryCompressionInfo}</p>}

            {galleryUrls.length > 0 && (
              <div style={{ display: "flex", flexWrap: "wrap", gap: 12, marginTop: 12 }}>
                {galleryUrls.map((url, index) => (
                  <div key={url + index} style={{ position: 'relative', width: 100 }}>
                    <img
                      src={url}
                      alt={`Imagem extra ${index + 1}`}
                      style={{ width: 100, height: 100, objectFit: 'cover', borderRadius: 8, border: "1px solid var(--border-color)" }}
                    />
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 4, gap: 4 }}>
                      <button
                        type="button"
                        onClick={() => moveGalleryImage(index, -1)}
                        disabled={index === 0}
                        style={{ flex: 1, padding: '2px 4px', fontSize: 12, cursor: index === 0 ? 'default' : 'pointer', opacity: index === 0 ? 0.4 : 1 }}
                      >
                        ◀
                      </button>
                      <button
                        type="button"
                        onClick={() => removeGalleryImage(index)}
                        style={{ flex: 1, padding: '2px 4px', fontSize: 12, background: '#ef4444', color: 'white', border: 'none', borderRadius: 4, cursor: 'pointer' }}
                      >
                        Remover
                      </button>
                      <button
                        type="button"
                        onClick={() => moveGalleryImage(index, 1)}
                        disabled={index === galleryUrls.length - 1}
                        style={{ flex: 1, padding: '2px 4px', fontSize: 12, cursor: index === galleryUrls.length - 1 ? 'default' : 'pointer', opacity: index === galleryUrls.length - 1 ? 0.4 : 1 }}
                      >
                        ▶
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div style={{ display: "flex", gap: 12, marginTop: 8 }}>
            <button
              type="submit"
              disabled={loading || uploading}
              style={{
                background: "#7c3aed",
                color: "white",
                padding: "12px 24px",
                border: "none",
                borderRadius: 6,
                cursor: (loading || uploading) ? "not-allowed" : "pointer",
                fontWeight: 600,
                flex: 1,
                opacity: (loading || uploading) ? 0.6 : 1
              }}
            >
              {loading ? "Adicionando..." : "💾 Adicionar Produto"}
            </button>
            
            <button
              type="button"
              onClick={() => router.push("/admin/products")}
              style={{
                background: "transparent",
                color: 'var(--text-secondary)',
                padding: "12px 24px",
                border: "1px solid var(--border-color)",
                borderRadius: 6,
                cursor: "pointer"
              }}
            >
              Cancelar
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}

// Componente exportado com proteção
export default function NewProductPage() {
  return (
    <AuthGuard>
      <NewProductContent />
    </AuthGuard>
  );
}