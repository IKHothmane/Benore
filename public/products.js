export const products = [
{id:'blue-pink',name:'Blue & Pink',color:'#72bdce',accent:'#ec9d9f',family:'Bleu',price:199,crop:[27,185,296,191],description:'Le bleu lumineux rencontre un rose délicat dans une composition florale aux accents dorés.'},
{id:'crystal',name:'Crystal',color:'#ded0bd',accent:'#fff',family:'Neutre',price:199,crop:[330,191,286,185],description:'Des reflets transparents et champagne pour une allure lumineuse et intemporelle.'},
{id:'purple-green',name:'Purple & Green',color:'#9d7697',accent:'#548a43',family:'Violet',price:219,crop:[641,186,295,190],description:'Un contraste violet et vert, inspiré des nuances d’un jardin précieux.'},
{id:'emerald',name:'Emerald',color:'#07844d',accent:'#4c9d39',family:'Vert',price:249,crop:[928,184,297,192],description:'Un vert intense, des formes ovales et des feuilles délicates : un collier qui affirme son élégance.'},
{id:'ruby',name:'Ruby',color:'#b91d43',accent:'#e95079',family:'Rouge',price:249,crop:[39,453,346,223],description:'Des nuances rouges et rosées pour un bijou romantique, affirmé et sophistiqué.'},
{id:'olive-fuchsia',name:'Olive & Fuchsia',color:'#8d8719',accent:'#b81e65',family:'Vert',price:219,crop:[447,448,353,228],description:'Un duo audacieux de vert olive et de rose fuchsia, rehaussé par des finitions dorées.'},
{id:'sapphire',name:'Sapphire',color:'#163977',accent:'#eba3b5',family:'Bleu',price:249,crop:[844,439,368,237],description:'Des tonalités bleu profond et rose tendre évoquant le raffinement des soirées habillées.'},
{id:'lime-fuchsia',name:'Lime & Fuchsia',color:'#a1a921',accent:'#dc2c61',family:'Vert',price:219,crop:[36,749,363,234],description:'Un vert lumineux associé au fuchsia pour un esprit joyeux et contemporain.'},
{id:'blue-pink-alt',name:'Blue & Pink Alt',color:'#6bc9d7',accent:'#f3acb8',family:'Bleu',price:199,crop:[440,750,361,233],description:'Une alternative aux tonalités bleu ciel et rose, pour une touche de fraîcheur.'},
{id:'green-fuchsia',name:'Green & Fuchsia',color:'#078c59',accent:'#d32d67',family:'Vert',price:229,crop:[852,743,372,240],description:'Des contrastes verts et fuchsia qui donnent à la composition florale toute sa personnalité.'}
];
export const shippingFee = 25;
// Numéro WhatsApp au format international, chiffres seulement (ex. 2126XXXXXXXX)
export const whatsapp = '';
export const money = n => new Intl.NumberFormat('fr-MA').format(n)+' DH';
