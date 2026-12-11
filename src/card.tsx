import React from "react";

interface CardProps {
    title: string;
    fontSize: number;
    background: string;
    avatar: string;
    siteName: string;
    siteHandle: string;
}

const layer = {
    position: "absolute",
    top: 0,
    left: 0,
    width: "100%",
    height: "100%",
} as const;

export function Card({ title, fontSize, background, avatar, siteName, siteHandle }: CardProps) {
    return (
        <div
            style={{
                width: "100%",
                height: "100%",
                display: "flex",
                position: "relative",
                backgroundColor: "#0f1115",
            }}
        >
            <img
                src={background}
                width={1200}
                height={630}
                style={{
                    ...layer,
                    objectFit: "cover",
                }}
            />
            <div
                style={{
                    ...layer,
                    display: "flex",
                    backgroundImage: "linear-gradient(180deg, rgba(0, 0, 0, 0.42) 0%, rgba(0, 0, 0, 0.72) 100%)",
                }}
            />
            <div
                style={{
                    ...layer,
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    justifyContent: "center",
                    padding: "64px 96px",
                }}
            >
                <div
                    style={{
                        maxWidth: "100%",
                        fontSize,
                        lineHeight: 1.35,
                        color: "#ffffff",
                        textAlign: "center",
                        overflowWrap: "break-word",
                        lineClamp: 4,
                    }}
                >
                    {title}
                </div>
                <div
                    style={{
                        display: "flex",
                        marginTop: 24,
                        fontSize: 44,
                        lineHeight: 1.4,
                        color: "#e8e8e8",
                    }}
                >
                    {siteName}
                </div>
                <div
                    style={{
                        display: "flex",
                        alignItems: "center",
                        marginTop: 20,
                    }}
                >
                    <img
                        src={avatar}
                        width={40}
                        height={40}
                        style={{ borderRadius: 20 }}
                    />
                    <span style={{ marginLeft: 12, fontSize: 28, color: "#d0d0d0" }}>
                        {siteHandle}
                    </span>
                </div>
            </div>
        </div>
    );
}
