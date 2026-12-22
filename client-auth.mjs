export function normalizePhone(value) {
  return String(value ?? '').replace(/\D/g,'');
}

export function normalizeName(value) {
  return String(value ?? '').trim().replace(/\s+/g,' ').toLocaleLowerCase('pt-BR');
}

export function validClientIdentity(name, phone) {
  const normalizedName=normalizeName(name), normalizedPhone=normalizePhone(phone);
  return normalizedName.length>=2 && normalizedName.length<=100 &&
    normalizedPhone.length>=10 && normalizedPhone.length<=15;
}
