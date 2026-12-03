export type AuthFieldErrors={username?:string;password?:string};

export function validateAuthFields(username:string,password:string):AuthFieldErrors {
  const errors:AuthFieldErrors={};
  if(!username.trim())errors.username="Enter a username.";
  else if(/\s/.test(username.trim()))errors.username="Usernames can’t contain spaces. Use letters, numbers, or underscores.";
  else if(!/^[A-Za-z0-9_]{3,20}$/.test(username.trim()))errors.username="Use 3–20 letters, numbers, or underscores.";
  if(!password)errors.password="Enter a password.";
  else if(password.length<8)errors.password="Use at least 8 characters for your password.";
  else if(password.length>128)errors.password="Use no more than 128 characters for your password.";
  return errors;
}
