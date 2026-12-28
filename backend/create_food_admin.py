import secrets
from getpass import getpass
from dotenv import load_dotenv
from storage import get_conn
from food.auth import cipher, digest, passwords, pyotp

if __name__ == "__main__":
    load_dotenv()
    name = input("管理员用户名 ").strip()
    password = getpass("密码（至少 12 位） ")
    if (
        not 1 <= len(name) <= 80
        or not 12 <= len(password) <= 256
        or password != getpass("再次输入 ")
    ):
        raise SystemExit("用户名或密码不符合要求")
    key = cipher()
    secret = pyotp.random_base32()
    print("在身份验证器中添加基于时间的密钥", secret)
    if not pyotp.TOTP(secret).verify(input("当前动态验证码 ").strip()):
        raise SystemExit("验证失败")
    codes = [secrets.token_hex(10) for _ in range(8)]
    with get_conn() as c:
        owner = c.execute(
            "INSERT INTO food.admins(username,password_hash,secret) VALUES(%s,%s,%s) RETURNING id",
            (name, passwords.hash(password), key.encrypt(secret.encode())),
        ).fetchone()["id"]
        for code in codes:
            c.execute(
                "INSERT INTO food.recovery_codes VALUES (%s,%s)", (owner, digest(code))
            )
    print("请离线妥善保管以下一次性恢复码", *codes, sep="\n")
