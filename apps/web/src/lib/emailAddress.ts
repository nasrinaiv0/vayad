const ADDRESS = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$/;

/** The service applies the same rule. */
export const isAddress = (value: string) => value.length <= 254 && ADDRESS.test(value);
