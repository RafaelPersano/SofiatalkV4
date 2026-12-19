import type { AvatarModality, CatalogItem } from '../types.ts';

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
};

export const AVATAR_MODALITY_LIST: ModalityPreset[] = [
  AVATAR_MODALITIES.general,
  AVATAR_MODALITIES['tech-training'],
  AVATAR_MODALITIES['property-maintenance'],
  AVATAR_MODALITIES['food-pizza'],
  AVATAR_MODALITIES['food-burger'],
  AVATAR_MODALITIES['food-sweets'],
];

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
