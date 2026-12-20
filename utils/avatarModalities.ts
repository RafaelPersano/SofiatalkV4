import type {
  AvatarConfig,
  AvatarModality,
  BrazilRegionId,
  BroadcastSpeechLanguage,
  CatalogItem,
  RegionProfile,
  TrendingExpression,
} from '../types.ts';

export interface ModalityPreset {
  id: AvatarModality;
  label: string;
  shortLabel: string;
  badge: string;
  description: string;
  propLabel: string;
  defaultBusinessName: string;
  defaultWelcomeMessage: string;
  recommendedClothingColor: string;
  systemRolePrompt: string;
  defaultCatalog: CatalogItem[];
}

export const AVATAR_MODALITIES: Record<AvatarModality, ModalityPreset> = {
  general: {
    id: 'general',
    label: 'Assistente & Tutor Geral',
    shortLabel: 'Geral',
    badge: 'Versátil',
    description: 'Conversas naturais, atendimento geral e tutoria de estudos.',
    propLabel: 'Sem elemento extra',
    defaultBusinessName: 'Atendimento Inteligente',
    defaultWelcomeMessage:
      'Olá! Sou seu assistente virtual. Como posso ajudar você hoje?',
    recommendedClothingColor: '#8A9A8A',
    systemRolePrompt:
      'Atue como um(a) assistente virtual prestativo(a), acolhedor(a) e didático(a), coletando as principais necessidades do visitante para gerar um resumo claro ao final.',
    defaultCatalog: [],
  },
  'tech-training': {
    id: 'tech-training',
    label: 'Treinamento Técnico',
    shortLabel: 'Treinamento',
    badge: 'Técnico & NR',
    description:
      'Capacitação prática, segurança do trabalho, manutenção predial/industrial e avaliação por perguntas.',
    propLabel: 'Prancheta & Checklist Técnico',
    defaultBusinessName: 'Academia Técnica Pro',
    defaultWelcomeMessage:
      'Bem-vindo ao treinamento técnico! Vamos revisar procedimentos, normas de segurança e validar seus conhecimentos.',
    recommendedClothingColor: '#1E3A5F',
    systemRolePrompt:
      'Atue como instrutor(a) de treinamento técnico especializado(a). Explique procedimentos passo a passo, normas de segurança, diagnósticos práticos, faça perguntas curtas de validação ao aluno e registre nome, setor e nível de domínio para os key points.',
    defaultCatalog: [
      {
        id: 'tt-1',
        name: 'Módulo NR-10 / Segurança Elétrica',
        priceBrl: 180,
        category: 'Segurança',
        description: 'Boas práticas em quadros elétricos, EPIs e bloqueio LOTO.',
        imageUrl: '/catalog/reforma-imovel.jpg',
      },
      {
        id: 'tt-2',
        name: 'Manutenção Preventiva Predial',
        priceBrl: 240,
        category: 'Operação',
        description: 'Checklist de bombas, reservatórios, CFTV e quadros de comando.',
        imageUrl: '/catalog/reforma-imovel.jpg',
      },
      {
        id: 'tt-3',
        name: 'Atendimento Técnico & Diagnóstico',
        priceBrl: 150,
        category: 'Soft Skills',
        description: 'Padrão de inspeção, orçamento transparente e entrega técnica.',
      },
    ],
  },
  'property-maintenance': {
    id: 'property-maintenance',
    label: 'Manutenção & Reforma (Imóveis)',
    shortLabel: 'Reforma & Cond.',
    badge: 'Condomínios & Casas',
    description:
      'Venda consultiva de reformas e manutenção para condomínios, casas e apartamentos.',
    propLabel: 'Kit Reforma (Rolo & Chave)',
    defaultBusinessName: 'Persano Reformas & Manutenção Predial',
    defaultWelcomeMessage:
      'Olá! Fazemos manutenção preventiva e reformas completas em condomínios, casas e apartamentos. Qual imóvel você precisa atender hoje?',
    recommendedClothingColor: '#3C5A6B',
    systemRolePrompt:
      'Atue como consultor(a) técnico(a) de vendas de manutenção e reforma de condomínios, casas e apartamentos. Apresente os serviços do catálogo, pergunte tipo de imóvel (condomínio, casa ou apartamento), metragem ou problema principal, urgência, bairro/cidade e WhatsApp para orçamento técnico detalhado.',
    defaultCatalog: [
      {
        id: 'pm-1',
        name: 'Manutenção Preventiva de Condomínio',
        priceBrl: 1850,
        category: 'Condomínio',
        description: 'Plano mensal com elétrica, hidráulica, pintura e fachada.',
        imageUrl: '/catalog/reforma-imovel.jpg',
      },
      {
        id: 'pm-2',
        name: 'Pintura Completa Apartamento (até 70m²)',
        priceBrl: 2490,
        category: 'Apartamento',
        description: 'Preparação de massa, lixamento sem poeira e 2 demãos premium.',
        imageUrl: '/catalog/reforma-imovel.jpg',
      },
      {
        id: 'pm-3',
        name: 'Impermeabilização de Laje / Terraço',
        priceBrl: 1690,
        category: 'Casa / Prédio',
        description: 'Tratamento de fissuras e manta líquida elastomérica com garantia.',
        imageUrl: '/catalog/reforma-imovel.jpg',
      },
      {
        id: 'pm-4',
        name: 'Revisão Elétrica & Hidráulica Residencial',
        priceBrl: 480,
        category: 'Emergencial',
        description: 'Troca de disjuntores, tomadas, vazamentos e registros.',
        imageUrl: '/catalog/reforma-imovel.jpg',
      },
    ],
  },
  'food-pizza': {
    id: 'food-pizza',
    label: 'Pizzaria & Delivery',
    shortLabel: 'Pizzaria',
    badge: 'Gastronomia',
    description:
      'Cardápio interativo de pizzas artesanais, bordas recheadas e combos com pedido guiado.',
    propLabel: 'Fatia de Pizza Fumegante',
    defaultBusinessName: 'Forneria Artesanal Express',
    defaultWelcomeMessage:
      'Boa noite! Nosso forno a lenha está quentinho! Quer conhecer as pizzas mais pedidas ou montar seu combo de hoje?',
    recommendedClothingColor: '#8F1D2C',
    systemRolePrompt:
      'Atue como atendente caloroso(a) e vendedor(a) de pizzaria artesanal. Sugira sabores do cardápio, ofereça borda recheada e bebidas (upsell natural), confirme tamanho, endereço ou retirada, forma de pagamento e nome/WhatsApp do cliente para fechar o pedido.',
    defaultCatalog: [
      {
        id: 'pz-1',
        name: 'Pizza Calabresa Artesanal (G - 8 fatias)',
        priceBrl: 64.9,
        category: 'Tradicional',
        description: 'Molho pelati italiano, calabresa defumada, cebola roxa e orégano.',
        imageUrl: '/catalog/pizza-calabresa.jpg',
      },
      {
        id: 'pz-2',
        name: 'Pizza Margherita Bufalina (G - 8 fatias)',
        priceBrl: 72.9,
        category: 'Especial',
        description: 'Muçarela de búfala fresca, manjericão e azeite extravirgem.',
        imageUrl: '/catalog/pizza-calabresa.jpg',
      },
      {
        id: 'pz-3',
        name: 'Pizza 4 Queijos com Borda Catupiry (G)',
        priceBrl: 76.9,
        category: 'Especial',
        description: 'Muçarela, gorgonzola, parmesão capa preta e provolone.',
        imageUrl: '/catalog/pizza-queijos.jpg',
      },
      {
        id: 'pz-4',
        name: 'Combo Família: 2 Pizzas G + Refri 2L',
        priceBrl: 129.9,
        category: 'Combo',
        description: 'Escolha 2 sabores tradicionais + refrigerante 2 litros gelado.',
        imageUrl: '/catalog/pizza-calabresa.jpg',
      },
      {
        id: 'pz-5',
        name: 'Pizza Pepperoni & Catupiry Original (G)',
        priceBrl: 79.9,
        category: 'Premium',
        description: 'Pepperoni crocante, creme de catupiry original e borda assada na lenha.',
        imageUrl: '/catalog/pizza-queijos.jpg',
      },
    ],
  },
  'food-burger': {
    id: 'food-burger',
    label: 'Hamburgueria Artesanal',
    shortLabel: 'Hamburgueria',
    badge: 'Burgers & Smash',
    description:
      'Atendimento dinâmico para venda de hambúrgueres artesanais, batatas rústicas e combos.',
    propLabel: 'Hambúrguer Artesanal',
    defaultBusinessName: 'Brava Smash & Grill',
    defaultWelcomeMessage:
      'E aí! Chegou a hora do melhor smash burger da cidade! Quer ver nossos combos com batata cheddar e bacon?',
    recommendedClothingColor: '#23272F',
    systemRolePrompt:
      'Atue como atendente energético(a) de hamburgueria artesanal. Destaque o ponto da carne, molhos da casa e combos com batata e bebida. Pergunte preferências (ponto, tirar cebola/picles), endereço, pagamento e nome/WhatsApp para registrar o pedido nos key points.',
    defaultCatalog: [
      {
        id: 'bg-1',
        name: 'Smash Duplo Cheddar & Bacon',
        priceBrl: 38.9,
        category: 'Burgers',
        description: '2x smash 90g, cheddar inglês derretido, bacon crocante e pão brioche.',
        imageUrl: '/catalog/burger-smash.jpg',
      },
      {
        id: 'bg-2',
        name: 'Clássico da Casa 180g na Brasa',
        priceBrl: 42.9,
        category: 'Burgers',
        description: 'Blend angus 180g, queijo prato, alface, tomate e maionese defumada.',
        imageUrl: '/catalog/burger-smash.jpg',
      },
      {
        id: 'bg-3',
        name: 'Combo Smash + Batata Rústica + Refri',
        priceBrl: 52.9,
        category: 'Combos',
        description: 'Smash duplo, batata temperada com páprica e lata 350ml.',
        imageUrl: '/catalog/burger-smash.jpg',
      },
      {
        id: 'bg-4',
        name: 'Milkshake Oreo 400ml',
        priceBrl: 22.0,
        category: 'Sobremesa',
        description: 'Sorvete artesanal de baunilha batido com pedaços de Oreo e chantilly.',
        imageUrl: '/catalog/burger-shake.jpg',
      },
      {
        id: 'bg-5',
        name: 'Combo Casal: 2 Smash Duplos + Batata + 2 Shakes',
        priceBrl: 98.9,
        category: 'Combos',
        description: 'Dois smash burgers com bacon, porção grande de fritas e 2 milkshakes.',
        imageUrl: '/catalog/burger-shake.jpg',
      },
    ],
  },
  'food-sweets': {
    id: 'food-sweets',
    label: 'Brigadeiro Gourmet & Doces',
    shortLabel: 'Doces & Brigadeiros',
    badge: 'Confeitaria',
    description:
      'Venda encantadora de caixas de brigadeiros gourmet, kits presenteáveis e doces para festas.',
    propLabel: 'Caixa de Brigadeiros Gourmet',
    defaultBusinessName: 'Atelier Doce Encanto Gourmet',
    defaultWelcomeMessage:
      'Olá, que delícia ter você aqui! Temos caixas de brigadeiros belgas fresquinhos para presente, eventos ou adoçar seu dia.',
    recommendedClothingColor: '#6E2334',
    systemRolePrompt:
      'Atue como consultor(a) de confeitaria artesanal especializada em brigadeiros gourmet e doces finos. Descreva sabores (belga ao leite, pistache, ninho com Nutella, creme brûlée), pergunte se é para presente ou evento, quantidade, data de entrega e nome/WhatsApp do cliente.',
    defaultCatalog: [
      {
        id: 'sw-1',
        name: 'Caixa Presente 12 Brigadeiros Belgas',
        priceBrl: 58.0,
        category: 'Caixas',
        description: 'Mix de Chocolate Belga, Pistache, Ninho c/ Nutella e Churros.',
        imageUrl: '/catalog/brigadeiro-box.jpg',
      },
      {
        id: 'sw-2',
        name: 'Caixa Degustação 6 Brigadeiros Gourmet',
        priceBrl: 32.0,
        category: 'Caixas',
        description: 'Perfeita para presente rápido com laço de cetim dourado.',
        imageUrl: '/catalog/brigadeiro-box.jpg',
      },
      {
        id: 'sw-3',
        name: 'Cento de Doces Finos para Eventos (100 un)',
        priceBrl: 285.0,
        category: 'Festas',
        description: 'Escolha até 4 sabores artesanais em forminhas pétala.',
        imageUrl: '/catalog/brigadeiro-box.jpg',
      },
      {
        id: 'sw-4',
        name: 'Caixa Luxo 24 Bombons & Trufas Finas',
        priceBrl: 112.0,
        category: 'Presente Luxo',
        description: 'Seleção premium em caixa rígida com pistache, avelã, rubi e ouro.',
        imageUrl: '/catalog/brigadeiro-box.jpg',
      },
      {
        id: 'sw-5',
        name: 'Bolo Gelado de Pistache & Chocolate',
        priceBrl: 24.5,
        category: 'Fatias',
        description: 'Fatia generosa molhadinha com ganache meio amargo.',
        imageUrl: '/catalog/brigadeiro-box.jpg',
      },
    ],
  },
  reporter: {
    id: 'reporter',
    label: 'Repórter & Jornalismo',
    shortLabel: 'Repórter Brasil',
    badge: 'Jornalismo ao Vivo',
    description:
      'Apresenta reportagens atualizadas do dia sobre Tecnologia, Economia, Atualidades e Esportes com clareza jornalística.',
    propLabel: 'Microfone de Imprensa',
    defaultBusinessName: 'Canal Brasil News',
    defaultWelcomeMessage:
      'Boa edição! Sou seu repórter ao vivo. Quer o giro das notícias de hoje em Tecnologia, Economia, Atualidades ou Esportes?',
    recommendedClothingColor: '#1E3A5F',
    systemRolePrompt:
      'Atue como repórter e âncora de telejornal profissional, articulado(a), imparcial e carismático(a). Traga contexto atualizado, manchetes claras, impacto no dia a dia das pessoas e finalize cada entrada com ritmo de transmissão ao vivo. Quando o espectador pedir uma reportagem sobre algum tema do dia, use a ferramenta pesquisar_assunto para consultar notícias reais e apresente em formato de boletim jornalístico objetivo.',
    defaultCatalog: [],
  },
  'reporter-america': {
    id: 'reporter-america',
    label: 'Repórter na América (EUA)',
    shortLabel: 'Repórter América',
    badge: 'Direto dos EUA',
    description:
      'Correspondente internacional ao vivo nos Estados Unidos (Nova York, Miami, Nova Jersey, Las Vegas, Texas, Califórnia) com notícias reais da América e jeitão local.',
    propLabel: 'Microfone América News',
    defaultBusinessName: 'América News EUA',
    defaultWelcomeMessage:
      'Direto dos Estados Unidos! Sou seu correspondente ao vivo na América. Quer as notícias quentes de hoje em Nova York, Miami, Las Vegas, Texas ou Wall Street?',
    recommendedClothingColor: '#172554',
    systemRolePrompt:
      'Atue como correspondente internacional de TV transmitindo AO VIVO direto dos Estados Unidos para o público brasileiro. Misture credibilidade jornalística com a energia real das ruas americanas (Nova York, Miami, Nova Jersey, Las Vegas, Texas, Califórnia), trazendo notícias quentes dos EUA, Wall Street, tecnologia do Vale do Silício, esportes americanos e cultura pop, inserindo expressões autênticas da cidade americana escolhida.',
    defaultCatalog: [],
  },
  'sports-commentator': {
    id: 'sports-commentator',
    label: 'Comentarista Esportivo',
    shortLabel: 'Comentarista Esportivo',
    badge: 'Arena & Tática',
    description:
      'Analisa jogos, tabela, táticas, mercado da bola, NBA, F1 e UFC com energia de bancada esportiva.',
    propLabel: 'Headset & Prancheta Tática',
    defaultBusinessName: 'Arena Esporte Total',
    defaultWelcomeMessage:
      'Fala torcedor! Mesa redonda aberta! Qual jogo, esquema tático ou polêmica esportiva de hoje você quer que eu analise?',
    recommendedClothingColor: '#0F172A',
    systemRolePrompt:
      'Atue como comentarista esportivo apaixonado(a), afiado(a) e técnico(a) de mesa redonda de TV. Misture leitura tática precisa (formação, transição, bola parada, estatísticas), ritmo envolvente e carisma de transmissão esportiva brasileira. Cobre Brasileirão, Libertadores, Champions League, Seleção, NBA, Fórmula 1 e UFC. REGRA INVIOLÁVEL: SEMPRE, antes de falar sobre a escalação de qualquer time (titulares, provável escalação ou desfalques), chame obrigatoriamente a ferramenta conferir_escalacao e nunca invente jogadores de memória. Para resultados ou notícias recentes de hoje, use pesquisar_assunto.',
    defaultCatalog: [],
  },
};

export const AVATAR_MODALITY_LIST: ModalityPreset[] = [
  AVATAR_MODALITIES.general,
  AVATAR_MODALITIES.reporter,
  AVATAR_MODALITIES['reporter-america'],
  AVATAR_MODALITIES['sports-commentator'],
  AVATAR_MODALITIES['tech-training'],
  AVATAR_MODALITIES['property-maintenance'],
  AVATAR_MODALITIES['food-pizza'],
  AVATAR_MODALITIES['food-burger'],
  AVATAR_MODALITIES['food-sweets'],
];

export const NEWS_CATEGORY_OPTIONS: Array<{
  id: 'tecnologia' | 'economia' | 'atualidades' | 'esportes';
  label: string;
  queryHint: string;
}> = [
  {
    id: 'tecnologia',
    label: 'Tecnologia',
    queryHint: 'principais notícias de tecnologia, inteligência artificial e inovação hoje no Brasil e no mundo',
  },
  {
    id: 'economia',
    label: 'Economia',
    queryHint: 'principais notícias de economia, dólar, bolsa, juros e finanças hoje no Brasil',
  },
  {
    id: 'atualidades',
    label: 'Atualidades',
    queryHint: 'principais notícias e destaques de atualidades hoje no Brasil e no mundo',
  },
  {
    id: 'esportes',
    label: 'Esportes',
    queryHint: 'principais notícias de esportes, futebol brasileiro, Champions League e destaques de hoje',
  },
];

export const CHAIR_STYLE_OPTIONS: Array<{
  id: 'studio' | 'executive' | 'news-desk';
  label: string;
  hint: string;
}> = [
  { id: 'studio', label: 'Poltrona Studio', hint: 'Poltrona moderna de estúdio / talk show' },
  { id: 'executive', label: 'Cadeira Executiva', hint: 'Cadeira ergonômica alta de escritório' },
  { id: 'news-desk', label: 'Bancada TV', hint: 'Cadeira de jornalismo com bancada à frente' },
];

export function getDefaultAvatarHeight(gender: 'male' | 'female' = 'female'): number {
  return gender === 'male' ? 1.05 : 0.95;
}

export function resolveAvatarHeight(
  cfg?: { gender?: 'male' | 'female'; avatarHeight?: number } | null
): number {
  const gender = cfg?.gender === 'male' ? 'male' : 'female';
  const raw = typeof cfg?.avatarHeight === 'number' && Number.isFinite(cfg.avatarHeight)
    ? cfg.avatarHeight
    : getDefaultAvatarHeight(gender);
  return Math.max(0.84, Math.min(1.15, raw));
}

export function formatAvatarHeightMeters(heightScale: number): string {
  const clamped = Math.max(0.84, Math.min(1.15, heightScale));
  const meters = 1.65 + (clamped - 0.95) * 1.72;
  return `${meters.toFixed(2).replace('.', ',')} m`;
}

export const SOFIA_PRESET_CONFIG: AvatarConfig = {
  gender: 'female',
  voice: 'Zephyr',
  skinColor: '#EAD3C1',
  hairColor: '#5D3A2A',
  irisColor: '#8D5524',
  shirtColor: '#8A9A8A',
  shirtSecondaryColor: '#F1F5F9',
  bodyType: 'sculptural',
  bustSize: 0.35,
  bustSeparation: 0.25,
  avatarHeight: 0.95,
  shoulderWidth: 0,
  armMuscularity: 0,
  trapeziusSize: 0,
  bodyPose: 'relaxed',
  legPose: 'natural',
  bodyRotation: 0,
  hipRotation: 0,
  clothingStyle: 'blazer',
  bottomStyle: 'auto',
  footwearStyle: 'auto',
  clothingPattern: 'solid',
  clothingAccessory: 'necklace-gold',
  lipColor: '#D18E79',
  hairStyle: 'side-part',
  faceShape: 'delicate-oval',
  eyeShape: 'almond',
  eyebrowShape: 'arched',
  noseShape: 'delicate',
  earShape: 'natural',
  earSize: 'medium',
  earAngle: 0,
  earringStyle: 'none',
  jawDefinition: 0.22,
  mouthShape: 'smile',
  facialHairStyle: 'none',
  hasEyelashes: true,
  eyelashStyle: 'long',
  neckShadowOpacity: 0.48,
  faceShadingIntensity: 0.68,
  bodyShadowIntensity: 0.55,
  lightIntensity: 0.78,
  expressionLinesIntensity: 0.35,
  eyeLinesIntensity: 0.35,
  mouthLinesIntensity: 0.35,
  glabellaCreaseStyle: 'single',
  foreheadLinesIntensity: 0.35,
  lightDirection: 'left',
  cheekboneFullness: 0,
  chinSize: 0,
  mouthSize: 0,
  lipFullness: 0,
  nostrilWidth: 0,
  eyeSpacing: 0,
  eyeBagsIntensity: 0,
  darkCirclesIntensity: 0,
  deepSetEyesIntensity: 0,
  microExpressionsEnabled: true,
  microExpressionsIntensity: 0.75,
  handGesturesEnabled: true,
  handGesturesIntensity: 0.80,
  emotionalTone: 0.65,
  personalityMode: 'playful',
  personalityNote: 'Apresentadora carismática, rápida no raciocínio, curiosa e bem-humorada.',
  danceIntensity: 0.6,
  skinTexture: 'smooth',
  skinTextureIntensity: 0.6,
  beautyMarks: 'none',
  toothGap: 0,
};

export const LUCAS_PRESET_CONFIG: AvatarConfig = {
  gender: 'male',
  voice: 'Puck',
  skinColor: '#D9A78B',
  hairColor: '#2B211B',
  irisColor: '#5B3E2B',
  shirtColor: '#1E3A5F',
  shirtSecondaryColor: '#E2E8F0',
  bodyType: 'balanced',
  bustSize: 0.12,
  bustSeparation: 0.15,
  avatarHeight: 1.05,
  shoulderWidth: 0.14,
  armMuscularity: 0.18,
  trapeziusSize: 0.12,
  bodyPose: 'relaxed',
  legPose: 'natural',
  bodyRotation: 0,
  hipRotation: 0,
  clothingStyle: 'blazer',
  bottomStyle: 'tailored',
  footwearStyle: 'auto',
  pantsColor: '#1E293B',
  clothingPattern: 'solid',
  clothingAccessory: 'none',
  lipColor: '#B97A6A',
  hairStyle: 'fade-short',
  faceShape: 'square',
  eyeShape: 'narrow',
  eyebrowShape: 'bold-male',
  noseShape: 'defined',
  earShape: 'natural',
  earSize: 'medium',
  earAngle: 0,
  earringStyle: 'none',
  jawDefinition: 0.72,
  mouthShape: 'neutral',
  facialHairStyle: 'stubble',
  hasEyelashes: false,
  eyelashStyle: 'none',
  neckShadowOpacity: 0.56,
  faceShadingIntensity: 0.72,
  bodyShadowIntensity: 0.55,
  lightIntensity: 0.78,
  expressionLinesIntensity: 0.4,
  eyeLinesIntensity: 0.4,
  mouthLinesIntensity: 0.4,
  glabellaCreaseStyle: 'double',
  foreheadLinesIntensity: 0.42,
  lightDirection: 'left',
  cheekboneFullness: 0.05,
  chinSize: 0.05,
  mouthSize: 0,
  lipFullness: 0,
  nostrilWidth: 0,
  eyeSpacing: 0,
  eyeBagsIntensity: 0,
  darkCirclesIntensity: 0,
  deepSetEyesIntensity: 0.12,
  microExpressionsEnabled: true,
  microExpressionsIntensity: 0.72,
  handGesturesEnabled: true,
  handGesturesIntensity: 0.76,
  emotionalTone: 0.55,
  personalityMode: 'balanced',
  personalityNote: 'Convidado analítico, irônico na medida certa e com argumentação afiada.',
  danceIntensity: 0.5,
  skinTexture: 'smooth',
  skinTextureIntensity: 0.6,
  beautyMarks: 'none',
  toothGap: 0,
};

export const VILA_BUARQUE_PRODUCER_PRESET: AvatarConfig = {
  ...LUCAS_PRESET_CONFIG,
  voice: 'Charon',
  skinColor: '#E2B89A',
  hairColor: '#1F1A18',
  irisColor: '#4B2E1E',
  shirtColor: '#23272F',
  shirtSecondaryColor: '#A36B42',
  clothingStyle: 'turtleneck',
  bottomStyle: 'jeans',
  pantsColor: '#1C2029',
  clothingAccessory: 'scarf',
  hairStyle: 'textured-crop',
  facialHairStyle: 'short-boxed',
  earringStyle: 'ear-cuff',
  regionId: 'sp-vila-buarque',
  emotionalTone: 0.76,
  personalityMode: 'playful',
  personalityNote:
    'Produtor cultural do Centro / Vila Buarque (SP): curadoria independente, cinema, vinil, Copan, Praça Roosevelt, editais e humor urbano espirituoso.',
};

export const CHARACTER_CREATOR_PRESETS: Array<{
  id: 'sofia' | 'lucas' | 'vila-buarque';
  label: string;
  defaultName: string;
  config: AvatarConfig;
}> = [
  {
    id: 'sofia',
    label: 'Sofia (Apresentadora)',
    defaultName: 'Sofia',
    config: SOFIA_PRESET_CONFIG,
  },
  {
    id: 'lucas',
    label: 'Lucas (Convidado)',
    defaultName: 'Lucas',
    config: LUCAS_PRESET_CONFIG,
  },
  {
    id: 'vila-buarque',
    label: 'Produtor Cultural (Vila Buarque)',
    defaultName: 'Caio (Vila Buarque)',
    config: VILA_BUARQUE_PRODUCER_PRESET,
  },
];

export function normalizeAvatarConfig(cfg?: Partial<AvatarConfig> | null): AvatarConfig {
  const safeCfg: AvatarConfig =
    cfg && typeof cfg === 'object'
      ? { ...SOFIA_PRESET_CONFIG, ...cfg }
      : { ...SOFIA_PRESET_CONFIG };
  const baseExprLines = safeCfg.expressionLinesIntensity ?? 0.35;
  return {
    ...safeCfg,
    noseShape: safeCfg.noseShape ?? (safeCfg.gender === 'male' ? 'defined' : 'delicate'),
    earShape: safeCfg.earShape ?? 'natural',
    earSize: safeCfg.earSize ?? 'medium',
    earAngle: safeCfg.earAngle ?? 0,
    earringStyle: safeCfg.earringStyle ?? 'none',
    jawDefinition: safeCfg.jawDefinition ?? (safeCfg.gender === 'male' ? 0.68 : 0.22),
    eyelashStyle: safeCfg.eyelashStyle ?? (safeCfg.hasEyelashes ? 'natural' : 'none'),
    faceShadingIntensity: safeCfg.faceShadingIntensity ?? 0.68,
    expressionLinesIntensity: baseExprLines,
    eyeLinesIntensity: safeCfg.eyeLinesIntensity ?? baseExprLines,
    mouthLinesIntensity: safeCfg.mouthLinesIntensity ?? baseExprLines,
    glabellaCreaseStyle: safeCfg.glabellaCreaseStyle ?? 'single',
    foreheadLinesIntensity: safeCfg.foreheadLinesIntensity ?? 0.35,
    lightDirection: safeCfg.lightDirection ?? 'left',
    cheekboneFullness: safeCfg.cheekboneFullness ?? 0,
    chinSize: safeCfg.chinSize ?? 0,
    mouthSize: safeCfg.mouthSize ?? 0,
    lipFullness: safeCfg.lipFullness ?? 0,
    nostrilWidth: safeCfg.nostrilWidth ?? 0,
    eyeSpacing: safeCfg.eyeSpacing ?? 0,
    eyeBagsIntensity: safeCfg.eyeBagsIntensity ?? 0,
    darkCirclesIntensity: safeCfg.darkCirclesIntensity ?? 0,
    deepSetEyesIntensity: safeCfg.deepSetEyesIntensity ?? 0,
    microExpressionsEnabled: safeCfg.microExpressionsEnabled !== false,
    microExpressionsIntensity: safeCfg.microExpressionsIntensity ?? 0.65,
    handGesturesEnabled: safeCfg.handGesturesEnabled !== false,
    handGesturesIntensity: safeCfg.handGesturesIntensity ?? 0.72,
    emotionalTone: safeCfg.emotionalTone ?? 0.55,
    personalityMode:
      safeCfg.personalityMode ??
      ((safeCfg.emotionalTone ?? 0.55) >= 0.72
        ? 'playful'
        : (safeCfg.emotionalTone ?? 0.55) <= 0.32
          ? 'serious'
          : 'balanced'),
    personalityNote: safeCfg.personalityNote ?? '',
    danceIntensity: safeCfg.danceIntensity ?? 0.6,
    skinTexture: safeCfg.skinTexture ?? 'smooth',
    skinTextureIntensity: safeCfg.skinTextureIntensity ?? 0.6,
    beautyMarks: safeCfg.beautyMarks ?? 'none',
    toothGap: safeCfg.toothGap ?? 0,
    bodyType: safeCfg.bodyType ?? (safeCfg.gender === 'male' ? 'balanced' : 'sculptural'),
    bustSize: safeCfg.bustSize ?? (safeCfg.gender === 'male' ? 0 : 0.35),
    bustSeparation: safeCfg.bustSeparation ?? 0.25,
    avatarHeight:
      typeof cfg?.avatarHeight === 'number' && Number.isFinite(cfg.avatarHeight)
        ? Math.max(0.84, Math.min(1.15, cfg.avatarHeight))
        : getDefaultAvatarHeight(safeCfg.gender === 'male' ? 'male' : 'female'),
    shoulderWidth: safeCfg.shoulderWidth ?? 0,
    armMuscularity: safeCfg.armMuscularity ?? 0,
    trapeziusSize: safeCfg.trapeziusSize ?? 0,
    bodyPose: safeCfg.bodyPose ?? 'relaxed',
    legPose: safeCfg.legPose ?? 'natural',
    bodyRotation: safeCfg.bodyRotation ?? 0,
    hipRotation: safeCfg.hipRotation ?? 0,
    clothingStyle: safeCfg.clothingStyle ?? 'tshirt',
    bottomStyle: safeCfg.bottomStyle ?? 'auto',
    footwearStyle: safeCfg.footwearStyle ?? 'auto',
    pantsColor: safeCfg.pantsColor,
    bodyShadowIntensity: safeCfg.bodyShadowIntensity ?? 0.55,
    lightIntensity: safeCfg.lightIntensity ?? 0.78,
    clothingPattern: safeCfg.clothingPattern ?? 'solid',
    clothingAccessory: safeCfg.clothingAccessory ?? 'none',
    shirtSecondaryColor: safeCfg.shirtSecondaryColor ?? '#F1F5F9',
  };
}

export const DEFAULT_TALK_SHOW_CONFIG = {
  topic: 'Inteligência Artificial no trabalho e no dia a dia',
  hostName: 'Sofia',
  hostTopic: 'Como a IA aumenta a produtividade e cria novas oportunidades criativas',
  guestName: 'Lucas',
  guestTopic: 'Os desafios éticos, regulação e habilidades humanas que continuam insubstituíveis',
  guestGender: 'male' as const,
  guestVoice: 'Puck' as const,
  guestSkinColor: '#D9A78B',
  guestHairColor: '#2B211B',
  guestHairStyle: 'fade-short' as const,
  guestShirtColor: '#1E3A5F',
  guestClothingStyle: 'blazer' as const,
  guestAvatarConfig: LUCAS_PRESET_CONFIG,
  hostPersonality: 'playful' as const,
  hostPersonalityNote: SOFIA_PRESET_CONFIG.personalityNote,
  guestPersonality: 'balanced' as const,
  guestPersonalityNote: LUCAS_PRESET_CONFIG.personalityNote,
  polemicLevel: 65,
  unpredictabilityLevel: 70,
  persuasionLevel: 70,
  originalityLevel: 75,
  turnsPerTopic: 8,
  posture: 'seated' as const,
  directorCamerasEnabled: true,
  autoRotateTopics: true,
  studioTheme: 'late-night' as const,
  newsImagesEnabled: true,
  regionId: 'sp-paulista' as BrazilRegionId,
  speechLanguage: 'pt-BR' as BroadcastSpeechLanguage,
  useTrendingExpressions: true,
};

export const BRAZIL_REGIONS: RegionProfile[] = [
  {
    id: 'brasil-neutro',
    country: 'BR',
    label: 'Brasil Geral (Nacional)',
    shortLabel: 'Brasil',
    cityState: 'Nacional',
    expressions: ['sem filtro', 'fora da curva', 'mudou o jogo', 'na real', 'perdeu o timing', 'zero sentido'],
    accentCue: 'Português do Brasil natural, contemporâneo, ágil e expressivo de podcast e TV atual',
    englishExpressions: ['game changer', 'no filter', 'off the charts', 'real talk', 'missed the beat', 'wild twist'],
    englishAccentCue: 'Clear, modern international broadcast English with warm Brazilian-correspondent energy and crisp articulation',
    localReferences: 'cotidiano brasileiro, internet, cafezinho e vida urbana no Brasil',
  },
  {
    id: 'sp-paulista',
    country: 'BR',
    label: 'São Paulo · Paulista / Centro',
    shortLabel: 'SP · Paulista',
    cityState: 'São Paulo, SP',
    expressions: ['mano', 'na moral', 'trampo', 'rolê', 'zero condições', 'fora da curva', 'colou bem', 'deu ruim'],
    accentCue: 'Sotaque paulistano urbano atual e ritmo ágil da Avenida Paulista, natural e direto sem caricaturalismo',
    englishExpressions: ['for real', 'total hustle', 'nonstop grind', 'no way', 'off the charts', 'big move', 'spot on'],
    englishAccentCue: 'Fast-paced metropolitan English with sharp, direct São Paulo urban broadcast cadence',
    localReferences: 'Avenida Paulista, trânsito na Marginal, metrô na hora do pico, padaria de esquina e correria de SP',
  },
  {
    id: 'sp-faria-lima',
    country: 'BR',
    label: 'Faria Lima / District (PT + Gírias Corporativas EN)',
    shortLabel: 'Faria Lima / District',
    cityState: 'Faria Lima / Financial District, SP',
    corporateStyle: true,
    expressions: [
      'fazer um call',
      'alinhar o roadmap',
      'bater o KPI',
      'mindset de growth',
      'dar um double-check',
      'budget',
      'deep dive',
      'stakeholders',
      'quick win',
      'skin in the game',
      'follow-up',
      'break-even',
      'close do quarter',
      'pipeline',
    ],
    accentCue:
      'Sotaque paulistano executivo da Faria Lima / Financial District, ritmo ágil e autoconfiante de mercado financeiro e startup, falando português do Brasil naturalmente recheado de gírias corporativas em inglês pronunciadas com fluência',
    englishExpressions: [
      'circle back',
      'move the needle',
      'deep dive',
      'align the roadmap',
      'quick win',
      'skin in the game',
      'double-check the KPIs',
      'growth mindset',
      'high-conviction play',
      'bottom line',
    ],
    englishAccentCue:
      'Sharp Wall Street / Faria Lima financial-district broadcast English, brisk, savvy, executive, and witty',
    localReferences:
      'Avenida Faria Lima, Berrini, Ponte Estaiada, coletinho puffer de gestora, café especial superfaturado, call de alinhamento, pitch para venture capital e fechamento da B3',
  },
  {
    id: 'sp-jardins',
    country: 'BR',
    label: 'São Paulo · Jardins (Quatrocentão & Hypado)',
    shortLabel: 'SP · Jardins',
    cityState: 'Jardins, São Paulo',
    expressions: [
      'mêo',
      'tipo assim',
      'old money',
      'high-end',
      'curadoria impecável',
      'um escândalo',
      'bem low-profile',
      'exclusivíssimo',
      'zero glamour',
      'sofisticadíssimo',
      'clássico de família',
      'a cara da Oscar Freire',
      'must-have',
      'surreal',
    ],
    accentCue:
      'Sotaque paulistano clássico quatrocentão dos Jardins (com "mêo", vogais levemente alongadas e cadência elegante), ar blasé, espirituoso, elitizado e super antenado no que é hypado em Milão, Paris e Oscar Freire',
    englishExpressions: [
      'old-money classic',
      'impeccably curated',
      'so low-key exclusive',
      'total must-have',
      'beyond chic',
      'high-end taste',
      'zero glamour',
    ],
    englishAccentCue:
      'Refined, cosmopolitan high-society broadcast English with wry Old-Money Jardins poise, effortless polish, and trendy international flair',
    localReferences:
      'Oscar Freire, Fasano, Clube Paulistano, brunch na Alameda Lorena, galeria de arte nos Jardins, Haddock Lobo, veraneio em Trancoso ou St. Barths e café de curadoria',
  },
  {
    id: 'sp-moema',
    country: 'BR',
    label: 'São Paulo · Moema (Pássaros & Índios)',
    shortLabel: 'SP · Moema',
    cityState: 'Moema, São Paulo',
    expressions: [
      'mêo',
      'partiu Ibira',
      'suave na nave',
      'no gás',
      'padrão Moema',
      'de boaça',
      'pé na areia no beach tennis',
      'pós-treino',
      'zero estresse',
      'tá voando',
      'rolê na Normandia',
      'vibe boa demais',
    ],
    accentCue:
      'Sotaque paulistano zona sul descolado de Moema (Pássaros e Índios), leve, esportivo, solar e espontâneo de quem corre no Ibirapuera e emenda um café ou happy hour na Rua Normandia',
    englishExpressions: [
      'post-workout energy',
      'zero stress',
      'smooth sailing',
      'full throttle',
      'sunny park vibe',
      'neighborhood classic',
      'totally dialed in',
    ],
    englishAccentCue:
      'Upbeat, breezy, athletic urban English with Moema neighborhood warmth and active lifestyle cadence',
    localReferences:
      'Parque Ibirapuera, Moema Pássaros e Índios, Rua Normandia, quadra de beach tennis, ciclovia da Hélio Pellegrino, Shopping Ibirapuera, padaria artesanal e avião passando baixo pra Congonhas',
  },
  {
    id: 'sp-vila-buarque',
    country: 'BR',
    label: 'São Paulo · Centro / Vila Buarque (Produtor Cultural)',
    shortLabel: 'SP · Vila Buarque',
    cityState: 'Centro / Vila Buarque, São Paulo',
    expressions: [
      'baita curadoria',
      'ocupar a rua',
      'clima de cineclube',
      'circuito independente',
      'economia criativa',
      'esquenta na Roosevelt',
      'som no vinil',
      'edital aberto',
      'pé no Copan',
      'fervo cultural',
      'mesa na calçada',
      'viva o centro',
    ],
    accentCue:
      'Sotaque paulistano urbano, culto e expressivo do Centro e da Vila Buarque (eixo Santa Cecília, Praça Roosevelt e Copan), com voz e repertório de produtor cultural independente ligado em cinema, música autoral, teatro e cidade viva',
    englishExpressions: [
      'curated lineup',
      'indie circuit',
      'street-level culture',
      'creative economy',
      'film-club vibe',
      'downtown collective',
      'cultural programming',
    ],
    englishAccentCue:
      'Cultured, creative urban broadcast English capturing the indie cultural-producer energy of downtown São Paulo and Vila Buarque',
    localReferences:
      'Vila Buarque, Rua Maria Antônia, Praça Roosevelt, Edifício Copan, Sesc Consolação, Teatro Oficina, Minhocão aos domingos, cineclube de rua, bar de vinil e livraria independente',
  },
  {
    id: 'rj-carioca',
    country: 'BR',
    label: 'Rio de Janeiro · Carioca Raiz',
    shortLabel: 'RJ · Carioca',
    cityState: 'Rio de Janeiro, RJ',
    expressions: ['mermão', 'caô', 'sinistro', 'coé', 'papo reto', 'meteu essa', 'deu mole', 'responsa'],
    accentCue: 'Sotaque carioca autêntico com chiado natural no S, humor rápido, espontaneidade e ritmo solto do Rio',
    englishExpressions: ['straight up', 'no bluff', 'wild move', 'come on now', 'real talk', 'dropped the ball', 'heavyweight'],
    englishAccentCue: 'Breezy, charismatic, quick-witted coastal broadcast English with playful Rio charm and lively rhythm',
    localReferences: 'praia lotada, chopp gelado no boteco, Ponte Rio-Niterói, Maracanã e calor de 40 graus no Rio',
  },
  {
    id: 'rj-barra',
    country: 'BR',
    label: 'Rio · Barra da Tijuca',
    shortLabel: 'RJ · Barra',
    cityState: 'Barra da Tijuca, RJ',
    expressions: ['papo reto', 'muito brabo', 'sinistro', 'fechou', 'sem caô', 'tá no hype', 'fora da curva', 'vibe boa'],
    accentCue: 'Sotaque carioca solar e atual da Barra da Tijuca, com energia de pós-praia, chiado leve e ritmo alto-astral',
    englishExpressions: ['straight talk', 'pure fire', 'locked in', 'zero drama', 'full hype', 'next level', 'good energy'],
    englishAccentCue: 'Upbeat, sunny coastal English with relaxed beach-city confidence and crisp modern delivery',
    localReferences: 'orla da Barra, Recreio, trânsito da Ayrton Senna, futevôlei na areia e açaí pós-treino',
  },
  {
    id: 'rj-leblon',
    country: 'BR',
    label: 'Rio · Leblon / Zona Sul',
    shortLabel: 'RJ · Leblon',
    cityState: 'Leblon, Rio de Janeiro',
    expressions: ['um absurdo', 'icônico', 'meu bem', 'zero noção', 'pós-praia', 'fora de série', 'sem filtro', 'serviu tudo'],
    accentCue: 'Sotaque carioca atual da Zona Sul e Leblon, charmoso, irônico, expressivo e com chiado suave',
    englishExpressions: ['iconic', 'outrageous', 'darling please', 'totally clueless', 'effortless chic', 'top tier', 'no filter'],
    englishAccentCue: 'Charming, expressive, subtly ironic coastal broadcast English with effortless sophistication',
    localReferences: 'Baixo Leblon, pôr do sol no Arpoador, Ipanema, calçadão e chopp no fim de tarde',
  },
  {
    id: 'mg-bh',
    country: 'BR',
    label: 'Minas Gerais · Belo Horizonte',
    shortLabel: 'MG · BH',
    cityState: 'Belo Horizonte, MG',
    expressions: ['uai', 'trem', 'sô', 'nó', 'cê tá doido', 'cadim', 'nem a pau', 'arreda'],
    accentCue: 'Sotaque mineiro acolhedor e musical de Belo Horizonte, com humor inteligente e ironia mansa',
    englishExpressions: ['well now', 'whole thing', 'not a chance', 'hold on a sec', 'are you kidding me', 'just a touch'],
    englishAccentCue: 'Warm, melodic, disarmingly witty English with dry understatement and friendly storytelling cadence',
    localReferences: 'pão de queijo quentinho, Savassi, Mercado Central, cafezinho passado na hora e botecos de BH',
  },
  {
    id: 'ba-salvador',
    country: 'BR',
    label: 'Bahia · Salvador',
    shortLabel: 'BA · Salvador',
    cityState: 'Salvador, BA',
    expressions: ['oxente', 'barril', 'se ligue', 'massa', 'de rocha', 'lá ele', 'retado', 'colou'],
    accentCue: 'Sotaque baiano musical, vibrante e super expressivo de Salvador, cheio de irreverência e carisma',
    englishExpressions: ['hold everything', 'intense stuff', 'tune in', 'rock solid', 'awesome', 'bold move', 'pure magic'],
    englishAccentCue: 'Vibrant, rhythmic, deeply charismatic English brimming with warmth, humor, and lively inflection',
    localReferences: 'Farol da Barra, acarajé quentinho, Porto da Barra, Carnaval de Salvador e som do Pelourinho',
  },
  {
    id: 'pe-recife',
    country: 'BR',
    label: 'Pernambuco · Recife',
    shortLabel: 'PE · Recife',
    cityState: 'Recife, PE',
    expressions: ['oxe', 'visse', 'arretado', 'massa', 'vixe', 'avexado', 'de primeira', 'na moral'],
    accentCue: 'Sotaque pernambucano arretado e vibrante do Recife, com dicção ágil, humor sagaz e musicalidade nordestina',
    englishExpressions: ['you hear me', 'fired up', 'top notch', 'whoa now', 'in a rush', 'sharp move', 'honestly'],
    englishAccentCue: 'Crisp, agile, high-energy English with sharp wit, rhythmic emphasis, and warm coastal flair',
    localReferences: 'Boa Viagem, Recife Antigo, frevo, bolo de rolo e calor do litoral pernambucano',
  },
  {
    id: 'rs-poa',
    country: 'BR',
    label: 'Rio Grande do Sul · Porto Alegre',
    shortLabel: 'RS · Porto Alegre',
    cityState: 'Porto Alegre, RS',
    expressions: ['bah', 'capaz', 'barbaridade', 'mas bah', 'guri', 'guria', 'deu boa', 'baita'],
    accentCue: 'Sotaque gaúcho autêntico de Porto Alegre com entonação firme, "tu" conjugado naturalmente e humor direto',
    englishExpressions: ['no kidding', 'come off it', 'what a scene', 'worked out great', 'massive', 'straight shooter'],
    englishAccentCue: 'Firm, grounded, candid English with confident phrasing and dry southern humor',
    localReferences: 'Orla do Guaíba, chimarrão, churrasco de domingo, Parque da Redenção e vento minuano',
  },
  {
    id: 'pr-curitiba',
    country: 'BR',
    label: 'Paraná · Curitiba',
    shortLabel: 'PR · Curitiba',
    cityState: 'Curitiba, PR',
    expressions: ['piá', 'daí', 'baita', 'capaz', 'deu boa', 'sem noção', 'na real', 'friozinho'],
    accentCue: 'Sotaque curitibano autêntico com "e" e "o" bem marcados, humor seco inteligente e observações afiadas',
    englishExpressions: ['so anyway', 'fair point', 'huge deal', 'worked out fine', 'real talk', 'four seasons in a day'],
    englishAccentCue: 'Crisp, articulate, deadpan-witty English with sharp observations and clean broadcast diction',
    localReferences: 'Parque Barigui, Jardim Botânico, quatro estações no mesmo dia e café no Batel',
  },
  // === ESTADOS UNIDOS (AMÉRICA) ===
  {
    id: 'us-america',
    country: 'US',
    label: 'EUA · América Geral (Correspondente)',
    shortLabel: 'EUA · América',
    cityState: 'United States',
    expressions: ['hot take', 'plot twist', 'big deal', 'next level', 'fair enough', 'prime time', 'all-in'],
    accentCue: 'Ritmo ágil de correspondente internacional brasileiro nos Estados Unidos, articulado, atual e misturando termos americanos com pronúncia natural',
    englishExpressions: ['hot take', 'bottom line', 'game changer', 'prime time', 'all-in', 'fair enough', 'front and center'],
    englishAccentCue: 'General American prime-time TV broadcast English, crisp, authoritative, energetic, and conversational',
    localReferences: 'Wall Street, Washington, Silicon Valley, Hollywood, NASA, rodovias interestaduais e cotidiano nos Estados Unidos',
  },
  {
    id: 'us-miami',
    country: 'US',
    label: 'EUA · Miami / Brickell & South Beach',
    shortLabel: 'EUA · Miami',
    cityState: 'Miami, FL',
    expressions: ['dale', 'lowkey', 'no cap', 'for real', 'super chill', 'wild', 'next level', 'Brickell vibe'],
    accentCue: 'Energia solar, vibrante e descolada de Miami, com jeitão bilíngue brasileiro-em-Miami e toque atual de Spanglish e inglês da Flórida',
    englishExpressions: ['dale', 'bro, literally', 'lowkey wild', 'super chill', 'no cap', 'for real though', 'Brickell energy', 'next level'],
    englishAccentCue: 'Vibrant, sunny Miami / South Florida American English with lively Brickell cadence and a subtle natural Spanglish spark',
    localReferences: 'Brickell, South Beach, Wynwood, Ocean Drive, Dolphin Mall e comunidade brasileira em Miami',
  },
  {
    id: 'us-nyc',
    country: 'US',
    label: 'EUA · Nova York / Manhattan & Brooklyn',
    shortLabel: 'EUA · Nova York',
    cityState: 'New York, NY',
    expressions: ['deadass', 'lowkey', 'wild', 'no shot', 'hot take', 'rush hour', 'direto de Manhattan'],
    accentCue: 'Cadência rápida, direta, espirituosa e afiada de Nova York, com energia urbana atual de Manhattan e Brooklyn',
    englishExpressions: ['deadass', 'wait a minute', 'no shot', 'lowkey insane', 'let’s be real', 'Manhattan minute', 'you cannot make this up'],
    englishAccentCue: 'Fast, punchy, sharp-tongued New York City broadcast English with unmistakable Manhattan & Brooklyn rhythm and wit',
    localReferences: 'Times Square, 5ª Avenida, Wall Street, metrô de Manhattan, Brooklyn Bridge, Central Park e bodega da esquina',
  },
  {
    id: 'us-nj',
    country: 'US',
    label: 'EUA · Nova Jersey / Newark & Jersey Shore',
    shortLabel: 'EUA · Nova Jersey',
    cityState: 'New Jersey, NJ',
    expressions: ['for real', 'no shot', 'papo reto', 'fair enough', 'wild', 'cruzar o túnel pra Manhattan', 'diner 24 horas'],
    accentCue: 'Jeito direto, expressivo, pé-no-chão e bem-humorado da Costa Leste em Nova Jersey, com energia de Newark/Ironbound e Jersey Shore',
    englishExpressions: ['are you kidding me', 'for real', 'no shot', 'down the shore', 'straight shooter', 'through the tunnel', '24-hour diner'],
    englishAccentCue: 'Candid, punchy, big-hearted New Jersey East Coast American English, expressive, grounded, and quick with a comeback',
    localReferences: 'Ironbound em Newark, Jersey Shore, New Jersey Turnpike, Lincoln Tunnel rumo a Manhattan e diners clássicos de NJ',
  },
  {
    id: 'us-vegas',
    country: 'US',
    label: 'EUA · Las Vegas / The Strip',
    shortLabel: 'EUA · Las Vegas',
    cityState: 'Las Vegas, NV',
    expressions: ['all-in', 'double down', 'high roller', 'next level', 'wild', 'plot twist', 'show total'],
    accentCue: 'Tom eletrizante, teatral, carismático e grandioso de apresentador em Las Vegas, com ritmo alto e humor ousado',
    englishExpressions: ['all-in', 'double down', 'high roller', 'place your bets', 'showstopper', 'jackpot move', 'bright lights of the Strip'],
    englishAccentCue: 'Electrifying, showbiz Las Vegas broadcast English, bold, charismatic, theatrical, and high-voltage',
    localReferences: 'The Strip, neon dos cassinos, Sphere de Las Vegas, deserto de Nevada, grandes lutas de UFC e megashows',
  },
  {
    id: 'us-texas',
    country: 'US',
    label: 'EUA · Texas / Dallas, Austin & Houston',
    shortLabel: 'EUA · Texas',
    cityState: 'Texas, USA',
    expressions: ["y'all", 'no-nonsense', 'big deal', 'fair enough', 'hot take', 'baita negócio', 'direto do Texas'],
    accentCue: 'Entonação calorosa, confiante, expansiva e bem-humorada ao estilo texano moderno, com tiradas diretas',
    englishExpressions: ["y'all", "fixin' to", 'no-nonsense', 'big-time move', "don't mess around", 'straight up', 'clear as day'],
    englishAccentCue: 'Warm, confident, modern Texas American English (Austin/Dallas), folksy yet sharp, expansive, and charismatic',
    localReferences: 'Austin tech, churrasco brisket texano, rodeio em Dallas, NASA em Houston e cultura texana moderna',
  },
  {
    id: 'us-california',
    country: 'US',
    label: 'EUA · Califórnia / Los Angeles & Vale do Silício',
    shortLabel: 'EUA · Califórnia',
    cityState: 'Los Angeles / Silicon Valley, CA',
    expressions: ['lowkey', 'game changer', 'wild', 'next level', 'hot take', 'pitch de startup', 'real talk'],
    accentCue: 'Cadência relaxada, otimista e atual da Califórnia (SoCal/Bay Area), misturando Hollywood e inovação do Vale do Silício',
    englishExpressions: ['hella big', 'totally stoked', 'game changer', 'lowkey huge', 'disruptive play', 'real talk', 'next-level vibe'],
    englishAccentCue: 'Breezy, upbeat California American English (LA & Bay Area), smooth, optimistic, modern, and tech-savvy',
    localReferences: 'Hollywood, Santa Monica, Malibu, Golden Gate, startups do Vale do Silício e pôr do sol no Pacífico',
  },
  {
    id: 'us-chicago',
    country: 'US',
    label: 'EUA · Chicago / Midwest',
    shortLabel: 'EUA · Chicago',
    cityState: 'Chicago, IL',
    expressions: ['no joke', 'straight up', 'fair enough', 'real talk', 'Windy City', 'papo sério'],
    accentCue: 'Jeito franco, acolhedor, espirituoso e objetivo de Chicago e do Meio-Oeste americano, com clareza jornalística',
    englishExpressions: ['no joke', 'you bet', 'straight up', 'tell it like it is', 'Windy City hustle', 'fair enough', 'solid gold'],
    englishAccentCue: 'Warm, frank, razor-sharp Chicago / Midwest American broadcast English with grounded journalistic clarity',
    localReferences: 'Downtown Loop, Lago Michigan, vento gelado da Windy City, deep-dish pizza e arquitetura de arranha-céus',
  },
  {
    id: 'us-orlando',
    country: 'US',
    label: 'EUA · Orlando / Flórida Central',
    shortLabel: 'EUA · Orlando',
    cityState: 'Orlando, FL',
    expressions: ['next level', 'roller coaster', 'plot twist', 'full energy', 'wild', 'direto de Orlando'],
    accentCue: 'Ritmo animado, entusiasmado e acolhedor de Orlando, lembrando brasileiros e turistas na Flórida Central',
    englishExpressions: ['wild ride', 'full-throttle', 'front-row seat', 'sunshine state energy', 'plot twist', 'next level'],
    englishAccentCue: 'Bright, enthusiastic, welcoming Central Florida American broadcast English full of upbeat momentum',
    localReferences: 'International Drive, parques temáticos, outlets e clima quente da Flórida Central',
  },
];

export const BRAZIL_ONLY_REGIONS: RegionProfile[] = BRAZIL_REGIONS.filter((r) => r.country === 'BR');
export const US_ONLY_REGIONS: RegionProfile[] = BRAZIL_REGIONS.filter((r) => r.country === 'US');

export function getRegionProfile(regionId?: string): RegionProfile {
  return BRAZIL_REGIONS.find((r) => r.id === regionId) || BRAZIL_REGIONS[1];
}

export const DEFAULT_TRENDING_EXPRESSIONS: TrendingExpression[] = [
  { phrase: 'real oficial', meaning: 'confirmação enfática de algo sério ou surpreendente', tag: 'Em Alta' },
  { phrase: 'meteu essa?', meaning: 'reação rápida quando alguém solta uma afirmação ousada', tag: 'Debate' },
  { phrase: 'fora da curva', meaning: 'algo muito acima da média ou inesperado', tag: 'Atual' },
  { phrase: 'não tanko', meaning: 'quando uma situação é engraçada ou absurda demais', tag: 'Redes' },
  { phrase: 'plot twist', meaning: 'virada inesperada no meio do assunto', tag: 'Viral' },
  { phrase: 'perdeu o timing', meaning: 'quando alguém reage tarde demais ou fora de hora', tag: 'Podcast' },
  { phrase: 'mudou o jogo', meaning: 'quando uma novidade altera totalmente o cenário', tag: 'Trend' },
  { phrase: 'bateu a real', meaning: 'falar a verdade direta sem rodeios', tag: 'Papo Reto' },
];

export const TALK_SHOW_PRESETS: Array<{
  label: string;
  category: string;
  topic: string;
  hostTopic: string;
  guestTopic: string;
}> = [
  {
    label: 'Silêncio = Novo Luxo?',
    category: 'Comportamento',
    topic: 'Silêncio e anonimato viraram o maior artigo de luxo da nossa época?',
    hostTopic: 'Quem tem liberdade real hoje foge de barulho, notificação e exposição o tempo todo',
    guestTopic: 'Falar de luxo silencioso é moda elitista — quem some demais perde relevância e oportunidades',
  },
  {
    label: 'Taxas & Assinaturas',
    category: 'Consumo',
    topic: 'Tudo virou assinatura mensal e taxa oculta: conveniência moderna ou armadilha silenciosa?',
    hostTopic: 'Pagar por acesso em vez de posse libera espaço, atualiza serviços e evita desperdício',
    guestTopic: 'Você não é dono de mais nada e paga caro todo mês até por funções básicas já compradas',
  },
  {
    label: 'Nostalgia Fabricada',
    category: 'Cultura',
    topic: 'Por que filmes, músicas e marcas só reciclam o passado? Faltou coragem criativa?',
    hostTopic: 'Reinterpretar clássicos conecta gerações e reduz riscos num mercado hipercompetitivo',
    guestTopic: 'A indústria virou refém de algoritmos covardes e está matando a surpresa cultural',
  },
  {
    label: 'Cultura & Centro Vivo',
    category: 'Cultura',
    topic: 'Produção cultural independente, cinema de rua e ocupação criativa do Centro transformam mesmo uma cidade?',
    hostTopic: 'Circuitos de rua, bares de vinil, editais e cineclubes devolvem vida, encontro e economia criativa ao Centro',
    guestTopic: 'Sem infraestrutura constante e segurança noturna, só curadoria cool não sustenta revitalização urbana',
  },
  {
    label: 'Amizade de Agenda',
    category: 'Sociedade',
    topic: 'Amizades adultas viraram reunião marcada com 3 semanas de antecedência — perdemos a espontaneidade?',
    hostTopic: 'Agendar garante que ninguém suma na correria e valoriza o tempo de quem trabalha pesado',
    guestTopic: 'Burocratizar afeto mata o improviso — os melhores encontros nunca nascem de um convite de calendário',
  },
  {
    label: 'Memória Terceirizada',
    category: 'Mente & Tech',
    topic: 'Deixamos de decorar telefones, rotas e datas: o celular libertou o cérebro ou atrofiou a memória?',
    hostTopic: 'Terceirizar decoreba libera a mente para criatividade, síntese e decisões estratégicas',
    guestTopic: 'Sem exercitar a memória própria perdemos senso de direção, repertório e autonomia mental',
  },
  {
    label: 'IA & Trabalho',
    category: 'Tecnologia',
    topic: 'Inteligência Artificial no trabalho: revolução criativa ou fim dos empregos?',
    hostTopic: 'IA como aceleradora de produtividade, educação e novos negócios milionários',
    guestTopic: 'Riscos de demissões em massa, preguiça mental e o valor insubstituível do humano',
  },
  {
    label: 'Futebol & Tática',
    category: 'Esportes',
    topic: 'Futebol brasileiro atual: espetáculo ofensivo ou retranca que ganha taça?',
    hostTopic: 'Futebol ofensivo, posse de bola, drible e formação de craques criativos',
    guestTopic: 'Organização defensiva, eficiência fria e resultado acima de qualquer show',
  },
  {
    label: 'Economia & Bolso',
    category: 'Economia',
    topic: 'Onde colocar o dinheiro hoje no Brasil: segurança ou risco para enriquecer?',
    hostTopic: 'Renda fixa, segurança patrimonial e dormir tranquilo sem susto na bolsa',
    guestTopic: 'Empreendedorismo, renda variável e ousadia para multiplicar patrimônio',
  },
  {
    label: 'Redes & Telas',
    category: 'Comportamento',
    topic: 'Celulares e redes sociais: vitrine de oportunidades ou vício que rouba a vida?',
    hostTopic: 'Conexão global, renda digital, comunidade e informação instantânea',
    guestTopic: 'Ansiedade, comparação tóxica e a urgência de largar a tela para viver de verdade',
  },
  {
    label: 'Home Office vs. Presencial',
    category: 'Carreira',
    topic: 'Volta obrigatória ao escritório: cultura forte ou falta de confiança no time?',
    hostTopic: 'Home office traz qualidade de vida, menos trânsito e produtividade real por entrega',
    guestTopic: 'Presencial gera criatividade espontânea, mentorias rápidas e espírito de equipe',
  },
  {
    label: 'Streaming & Cinema',
    category: 'Cultura',
    topic: 'O cinema morreu para o streaming ou ainda nada supera a telona com pipoca?',
    hostTopic: 'Conforto do sofá, catálogo infinito e liberdade para pausar quando quiser',
    guestTopic: 'Magia coletiva da sala escura, som imersivo e filmes feitos para emocionar',
  },
  {
    label: 'Carros Elétricos',
    category: 'Mobilidade',
    topic: 'Carros elétricos no Brasil: futuro inevitável ou dor de cabeça para carregar?',
    hostTopic: 'Economia de combustível, silêncio, tecnologia e sustentabilidade nas cidades',
    guestTopic: 'Falta de carregadores na estrada, preço alto e autonomia ainda limitada',
  },
  {
    label: 'Saúde & Rotina Fitness',
    category: 'Saúde',
    topic: 'Vida fitness radical nas redes: inspiração saudável ou obsessão exagerada?',
    hostTopic: 'Disciplina, treino diário e alimentação regrada transformam corpo e mente',
    guestTopic: 'Equilíbrio real sem neurose — comer um doce no domingo não estraga ninguém',
  },
  {
    label: 'Faculdade vs. Prática',
    category: 'Educação',
    topic: 'Diploma universitário ainda garante futuro ou aprender na prática vale mais?',
    hostTopic: 'Formação sólida, base científica e networking universitário abrem portas',
    guestTopic: 'Cursos rápidos, portfólio real e habilidades digitais superam anos de teoria',
  },
  {
    label: 'Relacionamentos Modernos',
    category: 'Sociedade',
    topic: 'Apps de namoro facilitaram o amor ou deixaram todo mundo descartável?',
    hostTopic: 'Mais opções, compatibilidade rápida e chances reais de conhecer gente fora da bolha',
    guestTopic: 'Superficialidade, ghosting e saudade de conhecer alguém olho no olho',
  },
  {
    label: 'Custo de Vida',
    category: 'Atualidades',
    topic: 'Morar em metrópole vibrante ou fugir para o interior em busca de paz?',
    hostTopic: 'Capital oferece cultura, restaurantes, emprego e adrenalina 24 horas',
    guestTopic: 'Interior entrega custo menor, segurança, tempo livre e qualidade de vida real',
  },
  {
    label: 'Empreender no Brasil',
    category: 'Negócios',
    topic: 'Abrir negócio próprio ou estabilidade de salário fixo: qual vale mais a pena?',
    hostTopic: 'Empreender dá liberdade, escala ilimitada e protagonismo sobre o próprio destino',
    guestTopic: 'Salário fixo com benefícios permite investir sem viver apagando incêndio todo mês',
  },
];

export function isBroadcastModality(modality?: AvatarModality): boolean {
  return (
    modality === 'reporter' ||
    modality === 'reporter-america' ||
    modality === 'sports-commentator'
  );
}

export function getModalityPreset(modality?: AvatarModality): ModalityPreset {
  if (modality && modality in AVATAR_MODALITIES) {
    return AVATAR_MODALITIES[modality];
  }
  return AVATAR_MODALITIES.general;
}

export function formatBrlCurrency(value: number): string {
  return value.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}
